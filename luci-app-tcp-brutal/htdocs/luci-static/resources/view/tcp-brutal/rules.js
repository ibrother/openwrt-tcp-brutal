'use strict';
'require view';
'require form';
'require rpc';
'require uci';
'require ui';
'require poll';

const callStatus = rpc.declare({
	object: 'luci.tcp_brutal',
	method: 'status',
	expect: {}
});

const callReload = rpc.declare({
	object: 'luci.tcp_brutal',
	method: 'reload',
	expect: {}
});

const callDeleteRule = rpc.declare({
	object: 'luci.tcp_brutal',
	method: 'delete_rule',
	params: ['dst'],
	expect: {}
});

function formatBytes(bytes) {
	const n = Number(bytes) || 0;
	if (n < 1024)
		return `${n} B`;
	const units = ['KiB', 'MiB', 'GiB', 'TiB'];
	let val = n / 1024;
	let idx = 0;
	while (val >= 1024 && idx < units.length - 1) {
		val /= 1024;
		idx++;
	}
	return `${val.toFixed(val >= 100 ? 1 : 2)} ${units[idx]}`;
}

function formatRate(bps) {
	if (bps == null || bps <= 0)
		return '';
	const mbps = (bps * 8) / 1e6;
	if (mbps >= 1)
		return `${mbps.toFixed(mbps >= 100 ? 1 : 2)} Mbps`;
	const kbps = (bps * 8) / 1e3;
	return `${kbps.toFixed(kbps >= 100 ? 0 : 1)} Kbps`;
}

function parseIPv4(ip) {
	const parts = ip.split('.');
	if (parts.length !== 4)
		return null;
	const bytes = [];
	for (let i = 0; i < 4; i++) {
		if (!/^\d+$/.test(parts[i]))
			return null;
		const v = parseInt(parts[i], 10);
		if (v < 0 || v > 255)
			return null;
		bytes.push(v);
	}
	return bytes;
}

function parseIPv6(ip) {
	const halves = ip.split('::');
	if (halves.length > 2)
		return null;

	const parseGroups = (s) => {
		if (!s)
			return [];
		const parts = s.split(':');
		const out = [];
		for (let i = 0; i < parts.length; i++) {
			const p = parts[i];
			if (i === parts.length - 1 && p.includes('.')) {
				const v4 = parseIPv4(p);
				if (!v4)
					return null;
				out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
			} else if (/^[0-9a-fA-F]{1,4}$/.test(p)) {
				out.push(parseInt(p, 16));
			} else {
				return null;
			}
		}
		return out;
	};

	const left = parseGroups(halves[0]);
	const right = halves.length === 2 ? parseGroups(halves[1]) : [];
	if (!left || !right)
		return null;

	const missing = 8 - (left.length + right.length);
	if (halves.length === 1 && missing !== 0)
		return null;
	if (halves.length === 2 && missing < 1)
		return null;

	const groups = left.concat(new Array(missing).fill(0), right);
	const bytes = [];
	for (const g of groups)
		bytes.push((g >> 8) & 0xff, g & 0xff);
	return bytes;
}

function formatIPv6(bytes) {
	const groups = [];
	for (let i = 0; i < 16; i += 2)
		groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));

	let bestStart = -1, bestLen = 0;
	let curStart = -1, curLen = 0;
	for (let i = 0; i < 8; i++) {
		if (groups[i] === '0') {
			if (curStart === -1)
				curStart = i;
			curLen++;
			if (curLen > bestLen) {
				bestStart = curStart;
				bestLen = curLen;
			}
		} else {
			curStart = -1;
			curLen = 0;
		}
	}

	if (bestLen >= 2) {
		const left = groups.slice(0, bestStart).join(':');
		const right = groups.slice(bestStart + bestLen).join(':');
		return `${left}::${right}`;
	}
	return groups.join(':');
}

function normalizePrefix(raw) {
	if (typeof raw !== 'string')
		return null;
	const s = raw.trim();
	if (!s)
		return null;

	const parts = s.split('/');
	if (parts.length > 2)
		return null;

	const isV6 = parts[0].includes(':');
	const bytes = isV6 ? parseIPv6(parts[0]) : parseIPv4(parts[0]);
	if (!bytes)
		return null;

	const maxPlen = isV6 ? 128 : 32;
	let plen = maxPlen;
	if (parts.length === 2) {
		if (!/^\d+$/.test(parts[1]))
			return null;
		plen = parseInt(parts[1], 10);
		if (plen < 0 || plen > maxPlen)
			return null;
	}

	let rem = plen;
	for (let i = 0; i < bytes.length; i++) {
		if (rem >= 8) {
			rem -= 8;
		} else if (rem > 0) {
			bytes[i] = bytes[i] & ((0xff << (8 - rem)) & 0xff);
			rem = 0;
		} else {
			bytes[i] = 0;
		}
	}

	const addr = isV6 ? formatIPv6(bytes) : bytes.join('.');
	return `${addr}/${plen}`;
}

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('tcp_brutal'),
			callStatus()
		]);
	},

	renderStatusBadge: function(text, bg, tooltip) {
		return E('span', {
			'style': `display:inline-block;padding:2px 8px;border-radius:3px;font-size:12px;font-weight:600;color:#fff;background:${bg};`,
			'title': tooltip || ''
		}, text);
	},

	updateLiveUI: function(status) {
		const now = Date.now();
		const prev = this._prevSample;
		const dtSec = prev ? (now - prev.ts) / 1000 : 0;

		const liveRates = {};
		let totalBps = 0;
		const rulesMap = (status && status.rules) || {};

		if (prev && dtSec > 0.5) {
			for (const dst in rulesMap) {
				const curSent = Number(rulesMap[dst].sent) || 0;
				const oldSent = prev.sentByDst[dst];
				if (oldSent != null && curSent >= oldSent) {
					const bps = (curSent - oldSent) / dtSec;
					liveRates[dst] = bps;
					totalBps += bps;
				}
			}
		}

		const nextSent = {};
		for (const dst in rulesMap)
			nextSent[dst] = Number(rulesMap[dst].sent) || 0;
		this._prevSample = { ts: now, sentByDst: nextSent };
		this._lastStatus = status;

		// Update top overview bar
		if (this._statusNodes) {
			const n = this._statusNodes;
			const loaded = !!(status && status.loaded && status.rules_available);
			const summary = (status && status.summary) || {};

			n.module.innerHTML = '';
			n.module.appendChild(
				loaded
					? this.renderStatusBadge(_('Loaded'), '#2e7d32', '/proc/net/tcp_brutal/rules')
					: this.renderStatusBadge(_('Not loaded'), '#c62828', _('Please ensure kmod-tcp-brutal is installed and loaded'))
			);

			n.activeRules.textContent = String(summary.active_rules || 0);
			n.totalMembers.textContent = String(summary.total_members || 0);
			const totalRateText = formatRate(totalBps);
			n.totalSent.textContent = totalRateText
				? `${formatBytes(summary.total_sent || 0)} (${totalRateText})`
				: formatBytes(summary.total_sent || 0);

			if (status && status.global_error) {
				n.errorBox.textContent = status.global_error;
				n.errorBox.style.display = '';
			} else {
				n.errorBox.style.display = 'none';
			}
		}

		// Update per-row live cells
		const globalEnabled = (uci.get('tcp_brutal', 'global', 'enabled') || '1') === '1';
		const routeErrors = (status && status.route_errors) || {};

		document.querySelectorAll('[data-brutal-cell]').forEach((el) => {
			const sid = el.getAttribute('data-sid');
			const kind = el.getAttribute('data-brutal-cell');
			const rawDst = uci.get('tcp_brutal', sid, 'dst') || '';
			const norm = normalizePrefix(rawDst);
			const enabled = globalEnabled && (uci.get('tcp_brutal', sid, 'enabled') || '1') === '1';
			const noroute = uci.get('tcp_brutal', sid, 'noroute') === '1';
			const info = norm ? rulesMap[norm] : null;
			const err = norm ? routeErrors[norm] : null;

			el.innerHTML = '';

			if (kind === 'route') {
				if (!enabled) {
					el.appendChild(this.renderStatusBadge(_('Disabled'), '#757575'));
				} else if (noroute) {
					el.appendChild(this.renderStatusBadge(_('Unmanaged'), '#607d8b', _('Route management disabled (noroute)')));
				} else if (info && info.route_active) {
					const tipParts = [];
					if (info.route_gateway)
						tipParts.push(`via ${info.route_gateway}`);
					if (info.route_oif)
						tipParts.push(`dev ${info.route_oif}`);
					tipParts.push(info.route_locked ? 'congctl lock brutal' : 'congctl brutal');
					el.appendChild(this.renderStatusBadge(_('Active'), '#2e7d32', tipParts.join(' ')));
				} else if (info) {
					const reason = (info.route_error || (err && err.error) || _('No matching proto 233 route'));
					el.appendChild(this.renderStatusBadge(_('Inactive'), '#ef6c00', reason));
				} else {
					const reason = (err && err.error) || _('Not yet applied (click Save & Apply)');
					el.appendChild(this.renderStatusBadge(_('Pending'), '#757575', reason));
				}
			} else if (kind === 'members') {
				el.textContent = info ? String(info.members) : '—';
			} else if (kind === 'sent') {
				if (!info) {
					el.textContent = '—';
				} else {
					const rText = formatRate(liveRates[norm]);
					el.appendChild(E('span', {}, formatBytes(info.sent)));
					if (rText) {
						el.appendChild(E('br'));
						el.appendChild(E('small', { 'style': 'color:#666;' }, rText));
					}
				}
			}
		});

		// Update unmanaged kernel rules section
		if (this._unmanagedWrap && this._unmanagedTbody) {
			const unmanaged = (status && status.unmanaged) || [];
			this._unmanagedTbody.innerHTML = '';

			if (!unmanaged.length) {
				this._unmanagedWrap.style.display = 'none';
			} else {
				this._unmanagedWrap.style.display = '';
				for (const item of unmanaged) {
					const rText = formatRate(liveRates[item.dst]);
					const sentNode = E('span', {}, formatBytes(item.sent));
					const sentCell = rText
						? E('td', { 'class': 'td' }, [sentNode, E('br'), E('small', { 'style': 'color:#666;' }, rText)])
						: E('td', { 'class': 'td' }, sentNode);

					const routeBadge = item.route_active
						? this.renderStatusBadge(_('Active'), '#2e7d32',
							[item.route_gateway ? `via ${item.route_gateway}` : '', item.route_oif ? `dev ${item.route_oif}` : ''].filter(Boolean).join(' '))
						: this.renderStatusBadge(_('None'), '#757575');

					const importBtn = E('button', {
						'class': 'btn cbi-button cbi-button-action',
						'style': 'margin-right:4px;',
						'click': ui.createHandlerFn(this, 'handleImportUnmanaged', item)
					}, _('Import'));

					const delBtn = E('button', {
						'class': 'btn cbi-button cbi-button-remove',
						'click': ui.createHandlerFn(this, 'handleDeleteUnmanaged', item.dst)
					}, _('Delete'));

					this._unmanagedTbody.appendChild(E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td' }, E('code', {}, item.dst)),
						E('td', { 'class': 'td' }, `${item.rate_mbps} Mbps`),
						E('td', { 'class': 'td' }, `${item.gain}x`),
						E('td', { 'class': 'td' }, item.lock ? _('Yes') : _('No')),
						E('td', { 'class': 'td' }, routeBadge),
						E('td', { 'class': 'td' }, String(item.id)),
						E('td', { 'class': 'td' }, String(item.members)),
						sentCell,
						E('td', { 'class': 'td cbi-section-actions' }, [importBtn, delBtn])
					]));
				}
			}
		}
	},

	handleReload: function() {
		return callReload().then((res) => {
			if (res && res.ok)
				ui.addNotification(null, E('p', _('TCP Brutal rules and routes have been reapplied.')), 'info');
			else
				ui.addNotification(null, E('p', (res && res.error) || _('Failed to reapply TCP Brutal rules.')), 'warning');
			return callStatus().then((st) => this.updateLiveUI(st));
		});
	},

	handleDeleteUnmanaged: function(dst) {
		return callDeleteRule(dst).then((res) => {
			if (res && res.ok)
				ui.addNotification(null, E('p', _('Deleted temporary rule: %s').format(dst)), 'info');
			else
				ui.addNotification(null, E('p', (res && res.error) || _('Failed to delete rule.')), 'warning');
			return callStatus().then((st) => this.updateLiveUI(st));
		});
	},

	handleImportUnmanaged: function(item) {
		const sid = uci.add('tcp_brutal', 'rule');
		uci.set('tcp_brutal', sid, 'enabled', '1');
		uci.set('tcp_brutal', sid, 'dst', item.dst);
		uci.set('tcp_brutal', sid, 'rate', String(item.rate_mbps));
		uci.set('tcp_brutal', sid, 'gain', String(item.gain));
		uci.set('tcp_brutal', sid, 'nolock', item.lock ? '0' : '1');
		uci.set('tcp_brutal', sid, 'noroute', item.route_active ? '0' : '1');
		return uci.save()
			.then(() => uci.apply())
			.then(() => callReload())
			.then(() => {
				ui.addNotification(null, E('p', _('Imported rule %s into persistent configuration.').format(item.dst)), 'info');
				window.location.reload();
			});
	},

	render: function(data) {
		const initialStatus = data[1] || {};
		const self = this;

		const m = new form.Map('tcp_brutal', _('TCP Brutal'),
			_('Manage persistent TCP Brutal destination rules and automatic congctl routes. All connections matching a destination prefix share the configured rate as one group.'));

		// Top live overview section
		const overview = m.section(form.NamedSection, 'global', 'global', _('Runtime Status'));
		overview.anonymous = false;
		overview.render = function() {
			const moduleNode = E('span', {}, '—');
			const activeRulesNode = E('strong', {}, '0');
			const totalMembersNode = E('strong', {}, '0');
			const totalSentNode = E('strong', {}, '0 B');
			const errorBox = E('div', { 'class': 'alert-message warning', 'style': 'display:none;margin-top:8px;' });

			self._statusNodes = {
				module: moduleNode,
				activeRules: activeRulesNode,
				totalMembers: totalMembersNode,
				totalSent: totalSentNode,
				errorBox: errorBox
			};

			const reloadBtn = E('button', {
				'class': 'btn cbi-button cbi-button-apply',
				'click': ui.createHandlerFn(self, 'handleReload')
			}, _('Reapply Routes'));

			return E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Runtime Status')),
				E('div', { 'class': 'table', 'style': 'margin-bottom:8px;' }, [
					E('div', { 'class': 'tr' }, [
						E('div', { 'class': 'td left', 'style': 'width:25%;' }, _('Kernel Module')),
						E('div', { 'class': 'td left', 'style': 'width:25%;' }, moduleNode),
						E('div', { 'class': 'td left', 'style': 'width:25%;' }, _('Active Rules')),
						E('div', { 'class': 'td left', 'style': 'width:25%;' }, activeRulesNode)
					]),
					E('div', { 'class': 'tr' }, [
						E('div', { 'class': 'td left' }, _('Active Connections (Members)')),
						E('div', { 'class': 'td left' }, totalMembersNode),
						E('div', { 'class': 'td left' }, _('Total Sent')),
						E('div', { 'class': 'td left' }, totalSentNode)
					])
				]),
				E('div', { 'style': 'margin-top:4px;' }, [reloadBtn]),
				errorBox
			]);
		};

		// Global settings section
		const gs = m.section(form.NamedSection, 'global', 'global', _('General Settings'));
		gs.anonymous = false;
		gs.addremove = false;

		let o = gs.option(form.Flag, 'enabled', _('Enable Rule Management'),
			_('When disabled, managed kernel rules and proto 233 routes are cleared while preserving saved configuration.'));
		o.default = '1';
		o.rmempty = false;

		// Persistent rules GridSection
		const s = m.section(form.GridSection, 'rule', _('Acceleration Rules'),
			_('Each rule maps a destination IP/CIDR prefix to a shared rate group. Updating a rule rate applies live without breaking existing connections.'));
		s.addremove = true;
		s.anonymous = true;
		s.sortable = true;
		s.nodescriptions = true;
		s.addbtntitle = _('Add Rule');

		o = s.option(form.Flag, 'enabled', _('Enable'));
		o.default = '1';
		o.rmempty = false;
		o.editable = true;

		o = s.option(form.Value, 'comment', _('Comment'));
		o.placeholder = _('Optional note');
		o.rmempty = true;

		o = s.option(form.Value, 'dst', _('Destination Prefix'),
			_('IPv4 or IPv6 address/CIDR (e.g. 203.0.113.5/32, 198.51.100.0/24, 2001:db8::/32). Host addresses without a mask default to /32 or /128.'));
		o.datatype = 'or(ipaddr,cidr)';
		o.rmempty = false;
		o.placeholder = '203.0.113.5/32';
		o.validate = function(section_id, value) {
			const norm = normalizePrefix(value);
			if (!norm)
				return _('Invalid IPv4/IPv6 address or CIDR prefix.');

			const sections = uci.sections('tcp_brutal', 'rule');
			for (const sec of sections) {
				if (sec['.name'] === section_id)
					continue;
				if (normalizePrefix(sec.dst || '') === norm)
					return _('Duplicate destination prefix: %s').format(norm);
			}
			return true;
		};

		o = s.option(form.Value, 'rate', _('Rate (Mbps)'),
			_('Total shared sending rate in Mbps for all connections to this destination. Set to what the path can actually sustain.'));
		o.rmempty = false;
		o.placeholder = '100';
		o.validate = function(section_id, value) {
			const n = Number(value);
			if (!value || !Number.isFinite(n) || n <= 0)
				return _('Rate must be a positive number (Mbps).');
			return true;
		};
		o.textvalue = function(section_id) {
			const v = this.cfgvalue(section_id);
			return v ? `${v} Mbps` : '—';
		};

		o = s.option(form.Value, 'gain', _('CWND Gain'),
			_('Optional congestion window gain multiplier (e.g. 2.0 for 2.0x; leave empty for kernel default 2.0).'));
		o.placeholder = '2.0';
		o.rmempty = true;
		o.validate = function(section_id, value) {
			if (!value || value.trim() === '')
				return true;
			const n = Number(value);
			if (!Number.isFinite(n) || n < 0.5 || n > 10.0)
				return _('Gain must be a number between 0.5 and 10.0.');
			return true;
		};
		o.textvalue = function(section_id) {
			const v = this.cfgvalue(section_id);
			return v ? `${v}x` : _('Default (2.0x)');
		};

		o = s.option(form.Flag, 'nolock', _('Allow App Override (nolock)'),
			_('Allow applications that natively support TCP Brutal to override congestion control parameters on these connections.'));
		o.default = '0';
		o.rmempty = true;
		o.modalonly = true;

		o = s.option(form.Flag, 'noroute', _('Do Not Manage Route (noroute)'),
			_('Only install the kernel rule without adding a proto 233 congctl route (for custom policy routing setups).'));
		o.default = '0';
		o.rmempty = true;
		o.modalonly = true;

		// Live read-only columns rendered in the grid
		o = s.option(form.DummyValue, '_route', _('Route'));
		o.modalonly = false;
		o.textvalue = function(section_id) {
			return E('span', { 'data-brutal-cell': 'route', 'data-sid': section_id }, '—');
		};

		o = s.option(form.DummyValue, '_members', _('Members'));
		o.modalonly = false;
		o.textvalue = function(section_id) {
			return E('span', { 'data-brutal-cell': 'members', 'data-sid': section_id }, '—');
		};

		o = s.option(form.DummyValue, '_sent', _('Sent'));
		o.modalonly = false;
		o.textvalue = function(section_id) {
			return E('span', { 'data-brutal-cell': 'sent', 'data-sid': section_id }, '—');
		};

		// Unmanaged kernel rules section (only visible if present)
		const unmanagedTbody = E('tbody');
		const unmanagedWrap = E('div', { 'class': 'cbi-section', 'style': 'display:none;margin-top:16px;' }, [
			E('h3', {}, _('Unmanaged Kernel Rules (Temporary)')),
			E('div', { 'class': 'cbi-section-descr' },
				_('These rules exist in /proc/net/tcp_brutal/rules (e.g. added via brutalctl) but are not saved in UCI and will not survive a reboot or reload.')),
			E('table', { 'class': 'table' }, [
				E('thead', {}, E('tr', { 'class': 'tr table-titles' }, [
					E('th', { 'class': 'th' }, _('Destination Prefix')),
					E('th', { 'class': 'th' }, _('Rate (Mbps)')),
					E('th', { 'class': 'th' }, _('Gain')),
					E('th', { 'class': 'th' }, _('Lock')),
					E('th', { 'class': 'th' }, _('Route')),
					E('th', { 'class': 'th' }, _('ID')),
					E('th', { 'class': 'th' }, _('Members')),
					E('th', { 'class': 'th' }, _('Sent')),
					E('th', { 'class': 'th' }, _('Actions'))
				])),
				unmanagedTbody
			])
		]);
		this._unmanagedWrap = unmanagedWrap;
		this._unmanagedTbody = unmanagedTbody;

		return m.render().then((mapEl) => {
			mapEl.appendChild(unmanagedWrap);
			this.updateLiveUI(initialStatus);

			poll.add(() => {
				return callStatus().then((st) => {
					this.updateLiveUI(st);
				});
			}, 3);

			return mapEl;
		});
	}
});
