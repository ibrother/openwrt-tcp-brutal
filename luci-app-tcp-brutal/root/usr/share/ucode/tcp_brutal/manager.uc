'use strict';

import { access, open, readfile, writefile, unlink, error as fs_error } from 'fs';
import * as rtnl from 'rtnl';
import { cursor } from 'uci';

export const RULES_PATH = '/proc/net/tcp_brutal/rules';
export const CONG_AVAIL_PATH = '/proc/sys/net/ipv4/tcp_available_congestion_control';
export const STATE_PATH = '/tmp/run/tcp-brutal.state.json';
export const ROUTE_PROTO = 233;

const AF_INET = rtnl.const.AF_INET;
const AF_INET6 = rtnl.const.AF_INET6;
const RTM_GETROUTE = rtnl.const.RTM_GETROUTE;
const RTM_NEWROUTE = rtnl.const.RTM_NEWROUTE;
const RTM_DELROUTE = rtnl.const.RTM_DELROUTE;
const NLM_F_DUMP = rtnl.const.NLM_F_DUMP;
const NLM_F_CREATE = rtnl.const.NLM_F_CREATE;
const NLM_F_REPLACE = rtnl.const.NLM_F_REPLACE;
const NLM_F_ACK = rtnl.const.NLM_F_ACK;
const RT_TABLE_MAIN = rtnl.const.RT_TABLE_MAIN;
const RTN_UNICAST = rtnl.const.RTN_UNICAST;
const RTN_LOCAL = rtnl.const.RTN_LOCAL;
const RT_SCOPE_UNIVERSE = rtnl.const.RT_SCOPE_UNIVERSE;
const RT_SCOPE_LINK = rtnl.const.RT_SCOPE_LINK;
const RTAX_CC_ALGO = rtnl.const.RTAX_CC_ALGO;

export function normalize_prefix(raw) {
	if (type(raw) != 'string')
		return null;

	const s = trim(raw);
	if (!length(s))
		return null;

	const parts = split(s, '/');
	if (length(parts) > 2)
		return null;

	const bytes = iptoarr(parts[0]);
	if (!bytes)
		return null;

	const is_v6 = (length(bytes) == 16);
	const max_plen = is_v6 ? 128 : 32;
	let plen = max_plen;

	if (length(parts) == 2) {
		if (!match(parts[1], /^[0-9]+$/))
			return null;
		plen = int(parts[1]);
		if (plen < 0 || plen > max_plen)
			return null;
	}

	// Zero out host bits beyond prefix length to match kernel canonicalization
	let rem = plen;
	for (let i = 0; i < length(bytes); i++) {
		if (rem >= 8) {
			rem -= 8;
		} else if (rem > 0) {
			bytes[i] = bytes[i] & ((0xff << (8 - rem)) & 0xff);
			rem = 0;
		} else {
			bytes[i] = 0;
		}
	}

	const addr = arrtoip(bytes);
	if (!addr)
		return null;

	return {
		family: is_v6 ? AF_INET6 : AF_INET,
		is_v6,
		addr,
		plen,
		cidr: `${addr}/${plen}`,
	};
};

export function module_status() {
	const rules_available = !!access(RULES_PATH);
	const avail = readfile(CONG_AVAIL_PATH) || '';
	const tokens = split(trim(avail), /\s+/);
	const loaded = rules_available || ('brutal' in tokens);

	return {
		loaded,
		rules_available,
	};
};

export function read_kernel_rules() {
	const content = readfile(RULES_PATH);
	if (content == null)
		return [];

	const rules = [];
	for (let line in split(content, '\n')) {
		line = trim(line);
		if (!length(line))
			continue;

		const fields = {};
		for (let tok in split(line, /\s+/)) {
			const idx = index(tok, '=');
			if (idx > 0)
				fields[substr(tok, 0, idx)] = substr(tok, idx + 1);
		}

		if (!fields.dst)
			continue;

		const rate_bps = int(fields.rate || 0);
		const gain_tenths = int(fields.gain || 20);
		push(rules, {
			dst: fields.dst,
			rate_bps,
			rate_mbps: +(sprintf('%.2f', rate_bps * 8.0 / 1000000.0)),
			gain_tenths,
			gain: +(sprintf('%.1f', gain_tenths / 10.0)),
			lock: (fields.lock == '1'),
			id: int(fields.id || 0),
			members: int(fields.members || 0),
			sent: int(fields.sent || 0),
		});
	}

	return rules;
};

export function list_proto_routes() {
	const routes = {};

	for (let fam in [AF_INET, AF_INET6]) {
		const dump = rtnl.request(RTM_GETROUTE, NLM_F_DUMP, { family: fam });
		if (type(dump) != 'array')
			continue;

		for (let r in dump) {
			if (r.protocol != ROUTE_PROTO)
				continue;

			const cidr = r.dst || (fam == AF_INET6 ? '::/0' : '0.0.0.0/0');
			const metrics = r.metrics || {};
			routes[cidr] = {
				cidr,
				family: fam,
				gateway: r.gateway || null,
				oif: r.oif || null,
				cc_algo: metrics.cc_algo || null,
				locked: !!((metrics.lock || 0) & (1 << RTAX_CC_ALGO)),
			};
		}
	}

	return routes;
};

function write_rules_cmd(cmd) {
	const fd = open(RULES_PATH, 'w');
	if (!fd)
		return { ok: false, error: fs_error() || `cannot open ${RULES_PATH}` };

	const written = fd.write(cmd + '\n');
	const err = fs_error();
	fd.close();

	if (written == null || written < 0)
		return { ok: false, error: err || 'write failed' };

	return { ok: true };
}

function route_lookup(norm) {
	if (norm.plen == 0) {
		const dump = rtnl.request(RTM_GETROUTE, NLM_F_DUMP, { family: norm.family });
		if (type(dump) == 'array') {
			for (let r in dump) {
				if (!r.dst && r.table == RT_TABLE_MAIN && r.protocol != ROUTE_PROTO && r.oif) {
					return {
						ok: true,
						gateway: r.gateway || null,
						oif: r.oif,
					};
				}
			}
		}
		return { ok: false, reason: 'no_route', error: 'no default route found' };
	}

	const res = rtnl.request(RTM_GETROUTE, 0, {
		family: norm.family,
		dst: norm.addr,
	});

	if (type(res) != 'object')
		return { ok: false, reason: 'no_route', error: rtnl.error() || 'no route to destination' };

	if (res.type == RTN_LOCAL)
		return { ok: false, reason: 'local', error: 'destination is a local address' };

	if (!res.oif)
		return { ok: false, reason: 'no_route', error: 'no output interface' };

	return {
		ok: true,
		gateway: res.gateway || null,
		oif: res.oif,
	};
}

export function route_add(norm, lock) {
	const lk = route_lookup(norm);
	if (!lk.ok)
		return lk;

	const metrics = { cc_algo: 'brutal' };
	if (lock)
		metrics.lock = (1 << RTAX_CC_ALGO);

	const payload = {
		family: norm.family,
		table: RT_TABLE_MAIN,
		protocol: ROUTE_PROTO,
		type: RTN_UNICAST,
		scope: (norm.is_v6 || lk.gateway) ? RT_SCOPE_UNIVERSE : RT_SCOPE_LINK,
		oif: lk.oif,
		metrics,
	};

	if (norm.plen > 0)
		payload.dst = norm.cidr;
	if (lk.gateway)
		payload.gateway = lk.gateway;

	const res = rtnl.request(RTM_NEWROUTE, NLM_F_CREATE | NLM_F_REPLACE | NLM_F_ACK, payload);
	if (!res)
		return { ok: false, reason: 'netlink_error', error: rtnl.error() || 'failed to install route' };

	return {
		ok: true,
		gateway: lk.gateway,
		oif: lk.oif,
	};
};

export function route_del(norm) {
	const payload = {
		family: norm.family,
		table: RT_TABLE_MAIN,
		protocol: ROUTE_PROTO,
	};
	if (norm.plen > 0)
		payload.dst = norm.cidr;

	rtnl.request(RTM_DELROUTE, NLM_F_ACK, payload);
};

export function route_flush() {
	const routes = list_proto_routes();
	for (let cidr in routes) {
		const norm = normalize_prefix(cidr);
		if (norm)
			route_del(norm);
	}
};

function parse_gain_tenths(raw) {
	if (raw == null || trim(`${raw}`) == '')
		return null;
	const g = +raw;
	if (g <= 0 || g != g)
		return null;
	// Accept decimal gain (e.g. 2.0 -> 20)
	return int(g * 10.0 + 0.5);
}

export function add_rule(opts) {
	const norm = normalize_prefix(opts.dst);
	if (!norm)
		return { ok: false, error: `invalid prefix: ${opts.dst}` };

	const mbps = +(opts.rate_mbps ?? opts.rate);
	if (!mbps || mbps <= 0 || mbps != mbps)
		return { ok: false, error: `invalid rate (Mbps): ${opts.rate_mbps ?? opts.rate}` };

	const rate_bps = int(mbps * 1000000.0 / 8.0 + 0.5);
	const gain_tenths = parse_gain_tenths(opts.gain);
	const nolock = !!opts.nolock;
	const noroute = !!opts.noroute;

	let cmd = `add ${norm.cidr} rate=${rate_bps}`;
	if (gain_tenths != null)
		cmd += ` gain=${gain_tenths}`;
	if (nolock)
		cmd += ' nolock';

	const wr = write_rules_cmd(cmd);
	if (!wr.ok)
		return wr;

	if (noroute) {
		route_del(norm);
		return { ok: true, cidr: norm.cidr, route_managed: false, route_ok: true };
	}

	const rt = route_add(norm, !nolock);
	return {
		ok: true,
		cidr: norm.cidr,
		route_managed: true,
		route_ok: rt.ok,
		route_reason: rt.reason || null,
		route_error: rt.error || null,
		gateway: rt.gateway || null,
		oif: rt.oif || null,
	};
};

export function del_rule(dst) {
	const norm = normalize_prefix(dst);
	if (!norm)
		return { ok: false, error: `invalid prefix: ${dst}` };

	const wr = write_rules_cmd(`del ${norm.cidr}`);
	route_del(norm);
	return wr;
};

function save_state(state) {
	writefile(STATE_PATH, sprintf('%J\n', state));
}

function load_state() {
	const raw = readfile(STATE_PATH);
	if (!raw)
		return {};
	try {
		return json(raw) || {};
	} catch (e) {
		return {};
	}
}

export function flush_all() {
	let wr = { ok: true };
	if (access(RULES_PATH))
		wr = write_rules_cmd('flush');
	route_flush();
	unlink(STATE_PATH);
	return wr;
};

function read_uci_config() {
	const ctx = cursor();
	ctx.load('tcp_brutal');

	const enabled = (ctx.get('tcp_brutal', 'global', 'enabled') ?? '1') == '1';
	const rules = [];
	ctx.foreach('tcp_brutal', 'rule', (s) => {
		push(rules, {
			section: s['.name'],
			enabled: (s.enabled ?? '1') == '1',
			comment: s.comment || '',
			dst: s.dst || '',
			rate: s.rate || '',
			gain: s.gain || '',
			nolock: (s.nolock == '1'),
			noroute: (s.noroute == '1'),
		});
	});

	return { enabled, rules };
}

export function sync_uci() {
	const cfg = read_uci_config();
	const mod = module_status();

	if (!cfg.enabled) {
		flush_all();
		return { ok: true, enabled: false, errors: {} };
	}

	if (!mod.rules_available) {
		const err = 'tcp-brutal kernel module is not loaded';
		save_state({ global_error: err, route_errors: {} });
		return { ok: false, enabled: true, error: err, errors: {} };
	}

	const desired = {};
	const route_errors = {};

	for (let r in cfg.rules) {
		if (!r.enabled)
			continue;
		const norm = normalize_prefix(r.dst);
		if (!norm) {
			route_errors[r.dst || r.section] = {
				reason: 'invalid_prefix',
				error: `invalid prefix: ${r.dst}`,
			};
			continue;
		}
		desired[norm.cidr] = r;
	}

	// Lossless diff sync: delete removed/disabled rules first, then add/update active ones
	const current = read_kernel_rules();
	for (let cur in current) {
		if (!(cur.dst in desired))
			del_rule(cur.dst);
	}

	for (let cidr, r in desired) {
		const res = add_rule({
			dst: cidr,
			rate: r.rate,
			gain: r.gain,
			nolock: r.nolock,
			noroute: r.noroute,
		});
		if (!res.ok) {
			route_errors[cidr] = {
				reason: 'rule_error',
				error: res.error,
			};
		} else if (res.route_managed && !res.route_ok) {
			route_errors[cidr] = {
				reason: res.route_reason || 'route_error',
				error: res.route_error || 'route install failed',
			};
		}
	}

	// Clean up any orphan proto 233 routes not belonging to active routed rules
	const existing_routes = list_proto_routes();
	for (let cidr in existing_routes) {
		const r = desired[cidr];
		if (!r || r.noroute) {
			const norm = normalize_prefix(cidr);
			if (norm)
				route_del(norm);
		}
	}

	save_state({ global_error: null, route_errors });
	return { ok: true, enabled: true, errors: route_errors };
};

export function get_status() {
	const mod = module_status();
	const cfg = read_uci_config();
	const kernel_rules = read_kernel_rules();
	const proto_routes = list_proto_routes();
	const state = load_state();
	const route_errors = state.route_errors || {};

	const uci_by_cidr = {};
	for (let r in cfg.rules) {
		const norm = normalize_prefix(r.dst);
		if (norm)
			uci_by_cidr[norm.cidr] = r;
	}

	const kernel_by_cidr = {};
	let total_members = 0;
	let total_sent = 0;

	for (let kr in kernel_rules) {
		const rt = proto_routes[kr.dst];
		const err = route_errors[kr.dst];
		const enriched = {
			dst: kr.dst,
			rate_bps: kr.rate_bps,
			rate_mbps: kr.rate_mbps,
			gain_tenths: kr.gain_tenths,
			gain: kr.gain,
			lock: kr.lock,
			id: kr.id,
			members: kr.members,
			sent: kr.sent,
			route_active: !!rt,
			route_gateway: rt ? rt.gateway : null,
			route_oif: rt ? rt.oif : null,
			route_locked: rt ? rt.locked : false,
			route_error: (!rt && err) ? err.error : null,
			route_reason: (!rt && err) ? err.reason : null,
		};
		kernel_by_cidr[kr.dst] = enriched;
		total_members += kr.members;
		total_sent += kr.sent;
	}

	const unmanaged = [];
	for (let kr in kernel_rules) {
		if (!(kr.dst in uci_by_cidr))
			push(unmanaged, kernel_by_cidr[kr.dst]);
	}

	return {
		loaded: mod.loaded,
		rules_available: mod.rules_available,
		enabled: cfg.enabled,
		global_error: state.global_error || null,
		rules: kernel_by_cidr,
		unmanaged,
		route_errors,
		summary: {
			active_rules: length(kernel_rules),
			total_members,
			total_sent,
		},
	};
};
