"use strict";
const rwText=require('../lib/language.cjs');
// Official SIWC protocol; adapted from the user-owned Orbit implementation.
// Credentials are private, versioned, and separate from Spotify and other apps.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChatGPTAccount = void 0;
exports.economyModel = economyModel;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = require("node:crypto");
const ISSUER = 'https://auth.openai.com', RESOURCE = 'https://api.openai.com/v1';
const scopes = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
class AuthorizationError extends Error {
    reconnect;
    constructor(message, reconnect = false) {
        super(message);
        this.reconnect = reconnect;
    }
}
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && (0, node_crypto_1.timingSafeEqual)(x, y); };
function authURL(value) { const u = new URL(value); if (u.origin !== ISSUER || u.username || u.password || u.hash)
    throw Error(rwText("Invalid OpenAI authentication address.")); return u.href; }
// Own OAuth identity and credentials: never imports Hunter/Codex/browser sessions.
// Protocol: https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
class ChatGPTAccount {
    db;
    directory;
    request;
    now;
    pending;
    refresh;
    metadataCache;
    modelCache;
    modelRequest;
    constructor(db, directory, request = (...args) => fetch(...args), now = () => Date.now()) {
        this.db = db;
        this.directory = directory;
        this.request = request;
        this.now = now;
        db.exec('CREATE TABLE IF NOT EXISTS chatgpt_account_versions(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at INTEGER NOT NULL,config TEXT NOT NULL,secret_file TEXT)');
    }
    saved() { const row = this.db.prepare('SELECT config,secret_file FROM chatgpt_account_versions ORDER BY id DESC LIMIT 1').get(); return row ? { config: JSON.parse(row.config), secret_file: row.secret_file } : undefined; }
    initial() { return { host_id: 'urn:uuid:' + (0, node_crypto_1.randomUUID)(), model: '', execution: 'account', activated_at: 0, settings_version: 0, enabled: false, dailyLimit: 4, webSearch: false }; }
    persist(config, tokens) {
        let file = this.saved()?.secret_file ?? null;
        if (tokens) {
            node_fs_1.default.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
            file = node_path_1.default.join(this.directory, 'oauth-' + (0, node_crypto_1.randomUUID)() + '.json');
            node_fs_1.default.writeFileSync(file, JSON.stringify(tokens), { flag: 'wx', mode: 0o600 });
        }
        this.db.prepare('INSERT INTO chatgpt_account_versions(created_at,config,secret_file) VALUES(?,?,?)').run(this.now(), JSON.stringify(config), file);
    }
    tokens(saved) { if (!saved.secret_file)
        throw Error(rwText("Connect your ChatGPT account in RealWave.")); return JSON.parse(node_fs_1.default.readFileSync(saved.secret_file, 'utf8')); }
    status() {
        const s = this.saved(), c = s?.config, connected = !!c?.profile && !c.reconnect_required && !!s?.secret_file && node_fs_1.default.existsSync(s.secret_file);
        return { connected, sharing: connected && !!c?.profile?.sharing, configured: connected && !!c?.profile?.sharing && !!c?.model && c.execution === 'account' && c.enabled === true, email: connected ? c?.profile?.email ?? '' : '', model: c?.model ?? '', execution: c?.execution ?? 'account', enabled: c?.enabled === true, dailyLimit: c?.dailyLimit ?? 4, webSearch: c?.webSearch === true, musicAccountId: c?.musicAccountId ?? null, models: this.modelCache?.identity === c?.profile?.id ? this.modelCache?.items : [], activated_at: c?.activated_at ?? 0, settings_version: c?.settings_version ?? 0, pending: !!this.pending && this.pending.expires_at > this.now(), error: c?.error ?? null, requires_login: !!c?.reconnect_required, manage_url: 'https://chatgpt.com/settings' };
    }
    execution() { return this.saved()?.config.execution ?? 'events'; }
    async json(response, limit = 512000) {
        const chunks = [];
        let size = 0;
        const reader = response.body?.getReader();
        if (!reader)
            throw Error(rwText("OpenAI returned an empty response."));
        for (;;) {
            const { value, done } = await reader.read();
            if (done)
                break;
            size += value.length;
            if (size > limit) {
                await reader.cancel();
                throw Error(rwText("OpenAI response exceeds limit."));
            }
            chunks.push(value);
        }
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    }
    async metadata() {
        if (this.metadataCache && this.metadataCache.until > this.now())
            return this.metadataCache.value;
        const r = await this.request(ISSUER + '/.well-known/openid-configuration', { signal: AbortSignal.timeout(15000), redirect: 'error' });
        if (!r.ok)
            throw Error(rwText("Unable to prepare ChatGPT sign-in."));
        const m = await this.json(r);
        if (m.issuer !== ISSUER)
            throw Error(rwText("Invalid identity provider."));
        for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri'])
            authURL(m[k]);
        this.metadataCache = { value: m, until: this.now() + 300000 };
        return m;
    }
    async beginLogin(callback, accountId) {
        if (!accountId || !this.db.prepare('SELECT id FROM accounts WHERE id=?').get(accountId))
            throw Error(rwText("Connect your Spotify library before ChatGPT."));
        const current = this.saved()?.config;
        if (current?.musicAccountId && current.musicAccountId !== accountId)
            throw Error(rwText("ChatGPT is connected to another local library."));
        const u = new URL(callback);
        if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || u.username || u.password || u.search || u.hash || u.pathname !== '/auth/chatgpt/callback')
            throw Error(rwText("Invalid sign-in callback."));
        if (this.pending?.url && this.pending.expires_at > this.now() && this.pending.redirect === u.href)
            return { url: this.pending.url, expires_at: this.pending.expires_at };
        const m = await this.metadata();
        let saved = this.saved();
        if (!saved) {
            this.persist(this.initial());
            saved = this.saved();
        }
        if (saved.config.musicAccountId !== accountId) {
            this.persist({ ...saved.config, musicAccountId: accountId });
            saved = this.saved();
        }
        const p = { verifier: (0, node_crypto_1.randomBytes)(48).toString('base64url'), state: (0, node_crypto_1.randomBytes)(32).toString('base64url'), nonce: (0, node_crypto_1.randomBytes)(32).toString('base64url'), redirect: u.href, client_id: saved.config.client_id ?? 'dynamic_agent_client', expires_at: this.now() + 600000, subject: saved.config.profile?.subject };
        this.pending = p;
        const target = new URL(authURL(m.authorization_endpoint));
        const args = { client_id: p.client_id, ext_agent_host_id: saved.config.host_id, response_type: 'code', redirect_uri: p.redirect, scope: scopes, resource: RESOURCE, state: p.state, nonce: p.nonce, code_challenge_method: 'S256', code_challenge: (0, node_crypto_1.createHash)('sha256').update(p.verifier).digest('base64url') };
        if (p.client_id === 'dynamic_agent_client')
            args.agent_name_hint = 'RealWave';
        for (const [key, value] of Object.entries(args))
            target.searchParams.set(key, value);
        p.url = target.href;
        return { url: target.href, expires_at: p.expires_at };
    }
    async token(form) {
        const m = await this.metadata(), r = await this.request(authURL(m.token_endpoint), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(30000), redirect: 'error' });
        if (!r.ok) {
            let code = '';
            try {
                const value = await this.json(r, 16000);
                code = String(value.error?.code ?? value.error ?? '');
            }
            catch { }
            const reconnect = r.status === 401 || r.status === 403 || ['invalid_grant', 'invalid_client', 'access_denied'].includes(code);
            throw new AuthorizationError(reconnect ? rwText("ChatGPT declined authorization. Reconnect.") : rwText("Could not renew ChatGPT authorization. Try again later."), reconnect);
        }
        const value = await this.json(r);
        if (typeof value.access_token !== 'string' || !value.access_token || typeof value.expires_in !== 'number' || !Number.isFinite(value.expires_in) || value.expires_in <= 0)
            throw Error(rwText("OpenAI returned an incomplete authorization."));
        return value;
    }
    async identity(jwt, client, nonce) {
        if (typeof jwt !== 'string' || jwt.length > 64000)
            throw Error(rwText("Invalid ChatGPT identity."));
        const parts = jwt.split('.');
        if (parts.length !== 3)
            throw Error(rwText("Invalid ChatGPT identity."));
        const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString()), claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
        if (header.alg !== 'RS256' || typeof header.kid !== 'string')
            throw Error(rwText("Invalid identity signature."));
        const m = await this.metadata(), r = await this.request(authURL(m.jwks_uri), { signal: AbortSignal.timeout(15000), redirect: 'error' });
        if (!r.ok)
            throw Error(rwText("Unable to verify ChatGPT identity."));
        const keys = (await this.json(r)).keys, key = Array.isArray(keys) ? keys.find(k => k.kid === header.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig')) : undefined;
        if (!key || !(0, node_crypto_1.verify)('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), (0, node_crypto_1.createPublicKey)({ key, format: 'jwk' }), Buffer.from(parts[2], 'base64url')))
            throw Error(rwText("Invalid identity signature."));
        const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud], now = this.now() / 1000;
        if (claims.iss !== ISSUER || !aud.includes(client) || claims.azp && claims.azp !== client || typeof claims.exp !== 'number' || claims.exp <= now || claims.nbf && claims.nbf > now + 60 || typeof claims.nonce !== 'string' || !same(claims.nonce, nonce) || typeof claims.sub !== 'string' || !claims.sub)
            throw Error(rwText("ChatGPT identity or authorization invalid."));
        return claims;
    }
    async completeLogin(params) {
        const p = this.pending;
        if (!p || p.expires_at <= this.now() || params.getAll('state').length !== 1 || !same(params.get('state') ?? '', p.state))
            throw Error(rwText("Sign-in expired or callback mismatch. Start again."));
        this.pending = undefined;
        if (params.has('error'))
            throw Error(rwText("Authorization incomplete. Return to RealWave and retry."));
        const client = params.get('client_id') || p.client_id, code = params.get('code');
        if (!code || params.getAll('code').length !== 1 || params.getAll('client_id').length > 1 || !client || client.length > 500 || /\s/.test(client) || client === 'dynamic_agent_client' || p.client_id !== 'dynamic_agent_client' && client !== p.client_id)
            throw Error(rwText("Invalid RealWave registration with ChatGPT."));
        // Preserve registration even if the authorization code expires during exchange.
        const before = this.saved();
        this.persist({ ...before.config, client_id: client });
        const value = await this.token({ grant_type: 'authorization_code', client_id: client, code, code_verifier: p.verifier, redirect_uri: p.redirect, resource: RESOURCE });
        const claims = await this.identity(value.id_token, client, p.nonce);
        if (p.subject && claims.sub !== p.subject)
            throw Error(rwText("Reconnect this profile with the same ChatGPT account."));
        if (!String(value.scope ?? '').split(' ').includes('chatgpt.tokens.use.direct'))
            throw Error(rwText("Authorize your ChatGPT plan to generate responses in RealWave."));
        const current = this.saved().config;
        this.persist({ ...current, profile: { id: (0, node_crypto_1.randomUUID)(), subject: claims.sub, email: typeof claims.email === 'string' ? claims.email : '', sharing: true, expires_at: this.now() + value.expires_in * 1000 }, enabled: true, reconnect_required: false, error: undefined, settings_version: current.settings_version + 1 }, { access_token: value.access_token, refresh_token: value.refresh_token, id_token: value.id_token });
        this.modelCache = undefined;
        return this.status();
    }
    fail(message, reconnect = false) { const c = this.saved()?.config; if (c && (c.error !== message || reconnect && !c.reconnect_required))
        this.persist({ ...c, error: message, reconnect_required: reconnect || c.reconnect_required }); }
    async access() {
        const saved = this.saved();
        if (!saved?.config.profile || saved.config.reconnect_required)
            throw Error(rwText("Connect your ChatGPT account in RealWave."));
        const t = this.tokens(saved);
        if (saved.config.profile.expires_at > this.now() + 90000)
            return t.access_token;
        if (!t.refresh_token) {
            this.fail(rwText("ChatGPT authorization expired. Reconnect."), true);
            throw Error(rwText("ChatGPT authorization expired. Reconnect."));
        }
        if (!this.refresh)
            this.refresh = (async () => {
                try {
                    const value = await this.token({ grant_type: 'refresh_token', client_id: saved.config.client_id, refresh_token: t.refresh_token, resource: RESOURCE });
                    const latest = this.saved();
                    if (latest.config.profile?.id !== saved.config.profile?.id)
                        throw Error(rwText("ChatGPT connection changed during renewal."));
                    if (value.scope && !String(value.scope).split(' ').includes('chatgpt.tokens.use.direct'))
                        throw new AuthorizationError(rwText("ChatGPT plan permission was not renewed."), true);
                    this.persist({ ...latest.config, profile: { ...latest.config.profile, expires_at: this.now() + value.expires_in * 1000 }, error: undefined }, { ...t, access_token: value.access_token, refresh_token: value.refresh_token ?? t.refresh_token, id_token: value.id_token ?? t.id_token });
                    return value.access_token;
                }
                catch (error) {
                    const reconnect = error instanceof AuthorizationError && error.reconnect, message = reconnect ? rwText("Reconnect ChatGPT to renew authorization.") : rwText("Unable to renew ChatGPT authorization. RealWave will retry.");
                    if (this.saved()?.config.profile?.id === saved.config.profile?.id)
                        this.fail(message, reconnect);
                    throw Error(message);
                }
            })().finally(() => { this.refresh = undefined; });
        return this.refresh;
    }
    httpError(status) {
        const text = status === 401 ? rwText("ChatGPT authorization denied. Reconnect.") : status === 403 ? rwText("This connection cannot use the ChatGPT plan.") : status === 429 ? rwText("ChatGPT account limit reached. Try again later.") : `${rwText("ChatGPT returned HTTP")} ${status}${rwText(". Try again later.")}`;
        this.fail(text, status === 401 || status === 403);
        return Error(text);
    }
    async models(force = false) {
        const s = this.saved();
        if (!s?.config.profile?.sharing || s.config.reconnect_required)
            throw Error(rwText("Connect and authorize your ChatGPT plan in RealWave."));
        const identity = s.config.profile.id;
        if (!force && this.modelCache?.identity === s.config.profile.id && this.modelCache.until > this.now())
            return this.modelCache.items;
        if (this.modelRequest?.identity === s.config.profile.id)
            return this.modelRequest.promise;
        const promise = (async () => {
            const key = await this.access(), r = await this.request(RESOURCE + '/models', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(30000), redirect: 'error' });
            if (!r.ok)
                throw this.httpError(r.status);
            // Catalogs contain substantial per-model metadata. Keep the smaller OAuth
            // limits, but allow a bounded 16 MiB response for this endpoint.
            const value = await this.json(r, 16 * 1024 * 1024), seen = new Set();
            const items = (Array.isArray(value.models) ? value.models : []).filter((m) => m.visibility === 'list' && typeof m.slug === 'string' && m.slug.length <= 160 && !seen.has(m.slug) && !!seen.add(m.slug)).map((m) => ({ id: m.slug, name: String(m.display_name || m.slug).slice(0, 200) }));
            if (this.saved()?.config.profile?.id !== identity)
                throw Error(rwText("Account changed while loading models."));
            if (!items.length)
                throw Error(rwText("No models available for this ChatGPT account."));
            this.modelCache = { identity, items, until: this.now() + 300000 };
            return items;
        })();
        this.modelRequest = { identity: s.config.profile.id, promise };
        try {
            return await promise;
        }
        finally {
            if (this.modelRequest?.promise === promise)
                this.modelRequest = undefined;
        }
    }
    async stream(model, instructions, input, webSearch = false, domains = []) {
        return require('./activity.cjs').generate(signal => this.streamResponse(model, instructions, input, webSearch, domains, signal));
    }
    async streamResponse(model, instructions, input, webSearch, domains, signal) {
        const before = this.saved().config, key = await this.access();
        const r = await this.request(RESOURCE + '/responses', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ model, instructions, input: [{ role: 'user', content: typeof input === 'string' ? input : JSON.stringify(input) }], store: false, stream: true, ...(webSearch ? { tools: [{ type: 'web_search', ...(domains.length ? {filters:{allowed_domains:[...new Set(domains)].slice(0,100)}} : {}) }], tool_choice:'required', include:['web_search_call.action.sources'] } : {}) }), signal: AbortSignal.any([signal,AbortSignal.timeout(180000)]), redirect: 'error' });
        if (!r.ok)
            throw this.httpError(r.status);
        if (!r.body)
            throw Error(rwText("ChatGPT returned an empty response."));
        const reader = r.body.getReader(), decoder = new TextDecoder();
        let buffer = '', text = '', completed = false, terminal, size = 0;
        const streamedItems=new Map(),streamedCitations=[];
        const consume = (line) => {
            if (!line.startsWith('data:'))
                return;
            const raw = line.slice(5).trim();
            if (!raw || raw === '[DONE]')
                return;
            const event = JSON.parse(raw);
            if (event.type === 'response.failed' || event.type === 'error' || event.type === 'response.incomplete') {
                const code = event.response?.error?.code ?? event.code;
                const message = code === 'subscription_sharing_usage_limit_exceeded' ? rwText("ChatGPT plan limit reached.") : code === 'subscription_sharing_usage_unavailable' ? rwText("ChatGPT plan unavailable for this account.") : rwText("ChatGPT response incomplete.");
                this.fail(message);
                throw Error(message);
            }
            if(event.type==='response.output_item.done'&&event.item)streamedItems.set(event.output_index??event.item.id,event.item);
            if(event.type==='response.output_text.annotation.added'&&event.annotation?.type==='url_citation')streamedCitations.push(event.annotation);
            if (event.type === 'response.output_text.delta')
                text += String(event.delta ?? '');
            if (event.type === 'response.completed') {
                if (event.response?.status && event.response.status !== 'completed')
                    throw Error(rwText("ChatGPT response interrupted."));
                completed = true;
                terminal = event.response;
            }
        };
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done)
                    break;
                size += value.length;
                if (size > 4 * 1024 * 1024)
                    throw Error(rwText("ChatGPT response exceeds limit."));
                buffer += decoder.decode(value, { stream: true });
                let end;
                while ((end = buffer.indexOf('\n')) >= 0) {
                    consume(buffer.slice(0, end).trimEnd());
                    buffer = buffer.slice(end + 1);
                }
            }
            buffer += decoder.decode();
            if (buffer.trim())
                consume(buffer.trimEnd());
        }
        catch (e) {
            await reader.cancel().catch(() => { });
            throw e;
        }
        if (!completed)
            throw Error(rwText("ChatGPT response interrupted before confirmation."));
        const output=terminal?.output?.length?terminal.output:[...streamedItems.values()];
        const final = output.flatMap((i) => i.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text).join('');
        if (final)
            text = final;
        if (!text.trim())
            throw Error(rwText("ChatGPT returned an empty response."));
        const after = this.saved().config;
        if (after.profile?.id !== before.profile?.id || after.settings_version !== before.settings_version)
            throw Error(rwText("ChatGPT settings changed. Response withheld."));
        const researchOutput=[...output,...streamedItems.values()];
        const cited = researchOutput.flatMap((i) => i.content ?? []).flatMap((c) => c.annotations ?? []).filter((a) => a.type === 'url_citation').map((a) => ({ url: a.url, title: a.title }));
        const searched=researchOutput.filter(i=>i.type==='web_search_call'&&i.status!=='failed').flatMap(i=>[...(i.action?.sources??[]),...(['open_page','find_in_page'].includes(i.action?.type)&&typeof i.action?.url==='string'?[{url:i.action.url}]:[])]).filter(s=>typeof s.url==='string').map(s=>({url:s.url,title:s.title||''}));
        const citations=[...new Map([...cited,...searched,...streamedCitations.map(c=>({url:c.url,title:c.title}))].map(c=>[c.url,c])).values()];
        return { text, citations, usage: { provider: 'chatgpt', billing: 'chatgpt_plan', model, ...terminal?.usage } };
    }
    async selectModel(model, confirmation) {
        if (confirmation !== 'USE_CHATGPT_ACCOUNT')
            throw Error(rwText("Confirm connection use in RealWave’s ChatGPT settings."));
        if (!(await this.models(true)).some(m => m.id === model))
            throw Error(rwText("Choose an available ChatGPT model."));
        const before = this.saved().config;
        const test = await this.stream(model, "Run only the requested connection test without tools.", "Respond exactly with REALWAVE_CONEXAO_OK");
        if (test.text.trim() !== 'REALWAVE_CONEXAO_OK')
            throw Error(rwText("Connection test returned an unexpected response."));
        const c = this.saved().config;
        if (c.profile?.id !== before.profile?.id || c.settings_version !== before.settings_version)
            throw Error(rwText("Connection changed during testing. Select the model again."));
        this.persist({ ...c, model, execution: 'account', activated_at: c.execution === 'account' && c.activated_at ? c.activated_at : this.now(), settings_version: c.settings_version + 1, error: undefined });
        return { ...this.status(), tested: true };
    }
    async generate(instructions, input, options = {}) {
        const c = this.saved()?.config;
        if (!this.status().configured || !c?.model)
            throw Error(rwText("Connect ChatGPT and choose a model in RealWave."));
        if (!(await this.models()).some(m => m.id === c.model))
            throw Error(rwText("Selected model unavailable. Choose another in RealWave."));
        return this.stream(c.model, instructions, input, c.webSearch === true && options.webSearch !== false, options.domains || []);
    }
    async configure(accountId, options) {
        const saved = this.saved();
        if (!saved?.config.profile || saved.config.musicAccountId !== accountId)
            throw Error(rwText("Connect ChatGPT for this library."));
        const patch = {};
        if (options.dailyLimit !== undefined) {
            if (!Number.isInteger(options.dailyLimit) || options.dailyLimit < 1 || options.dailyLimit > 12)
                throw Error(rwText("Choose 1–12 requests per day."));
            patch.dailyLimit = options.dailyLimit;
        }
        for (const k of ['enabled', 'webSearch'])
            if (options[k] !== undefined) {
                if (typeof options[k] !== 'boolean')
                    throw Error(rwText("Invalid configuration."));
                patch[k] = options[k];
            }
        if ((options.model !== undefined && options.model !== saved.config.model) || (options.enabled === true && !saved.config.model)) {
            const items = await this.models();
            const selected = options.model || economyModel(items);
            if (!items.some(m => m.id === selected))
                throw Error(rwText("Choose a model available to your account."));
            patch.model = selected;
        }
        const current = this.saved().config;
        if (current.profile?.id !== saved.config.profile.id)
            throw Error(rwText("Connection changed. Try again."));
        this.persist({ ...current, ...patch, error: undefined, settings_version: current.settings_version + 1 });
        return this.status();
    }
    async initializeModel() { const c = this.saved()?.config; if (c?.profile && c.enabled)
        await this.configure(c.musicAccountId, { enabled: true, model: c.model || '' }); return this.status(); }
}
exports.ChatGPTAccount = ChatGPTAccount;
function economyModel(items) { return items.find(m => /\b(luna|nano)\b/i.test(m.id))?.id || items.find(m => /\bmini\b/i.test(m.id))?.id || items[0]?.id || ''; }
