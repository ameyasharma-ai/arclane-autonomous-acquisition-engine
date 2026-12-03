import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import crypto from 'crypto';
import { AuditLogger } from './engine/audit_logger.js';
import { ApprovalQueue } from './engine/approval_queue.js';
import { DeduplicationEngine } from './engine/deduplication.js';
import { FollowUpEngine } from './engine/follow_up.js';
import { loadGoogleSheet, clearCrmSheet, clearHostedCrmFields } from './sheets.js';
import { agencyPublisher } from './agency_publisher.js';
import { photoPolicy } from './engine/photo_policy.js';
import { WebsiteBuilder } from './builder.js';
import { LLMClient } from './llm.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HISTORY_FILE = path.join(__dirname, '../data/web_ui_history.json');

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'arclane2026!';
const AUTH_SECRET = process.env.ADMIN_SESSION_SECRET || 'arclane-sales-os-auth-secret-key-2026';
const EXPECTED_AUTH_TOKEN = crypto.createHmac('sha256', AUTH_SECRET).update('arclane-authenticated').digest('hex');

function parseCookieString(rc) {
    const list = {};
    if (rc) {
        rc.split(';').forEach(cookie => {
            const parts = cookie.split('=');
            if (parts.length >= 2) {
                list[parts[0].trim()] = decodeURI(parts.slice(1).join('='));
            }
        });
    }
    return list;
}

function checkAuth(req) {
    const cookies = parseCookieString(req.headers.cookie);
    if (cookies['arclane_session'] === EXPECTED_AUTH_TOKEN) return true;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7);
        if (token === EXPECTED_AUTH_TOKEN) return true;
    }
    return false;
}

class WebUIServer {
    constructor() {
        this.app = express();
        this.server = createServer(this.app);
        this.io = new Server(this.server);
        this.port = process.env.PORT || 3000;
        this.commandHandlers = {};
        this.history = [];
        this.syncToTelegramHook = null;
        this.scheduler = null;
        this.currentRunningTask = null;

        // Analytics & State instances
        this.auditLogger = new AuditLogger();
        this.auditLogger.onUpdate = (metrics) => {
            try {
                this.io.emit('metrics_update', metrics);
            } catch (e) {}
        };
        this.approvalQueue = new ApprovalQueue();
        this.dedup = new DeduplicationEngine();
        this.followUp = new FollowUpEngine();
        this.llmClient = new LLMClient();
        this._sheetContextCache = { ts: 0, text: '' };

        // Security Middlewares & Headers
        this.app.use((req, res, next) => {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('X-Frame-Options', 'SAMEORIGIN');
            res.setHeader('X-XSS-Protection', '1; mode=block');
            res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
            next();
        });

        this.app.use(express.json({ limit: '2mb' }));
        this.loadHistory();

        // Serve static dashboard files from 'public' directory
        this.app.use(express.static(path.join(__dirname, '../public')));

        // Serve plan documents & HTML roadmaps from 'plan' directory
        this.app.use('/plan', express.static(path.join(__dirname, '../plan')));

        // Serve local generated client demo websites
        this.app.use('/sites', express.static(path.join(__dirname, '../generated_sites')));

        // REST API endpoints for the Real-Time Sales & Pipeline Analytics Dashboard
        this.setupApiRoutes();

        this.io.on('connection', async (socket) => {
            console.log(`[WebUI] Client connected: ${socket.id}`);
            
            // Send existing history & live metrics (capped to last 50 to prevent iOS Safari memory exhaustion)
            socket.emit('history', this.history.slice(-50));
            try {
                const initialMetrics = this.auditLogger.getCachedAnalytics();
                socket.emit('metrics_update', initialMetrics);
                // Trigger background refresh if stale
                this.auditLogger.getAnalytics().catch(() => {});
            } catch (e) {}

            socket.emit('process_status', this.getBusyStatus());
            try {
                const settingsPath = path.join(__dirname, '../scraper/config/settings.json');
                if (fs.existsSync(settingsPath)) {
                    const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
                    socket.emit('llm_provider_update', {
                        mode: s.llm?.provider_mode || 'default',
                        primary_provider: s.llm?.primary_provider || 'gemini'
                    });
                }
            } catch (e) {}

            socket.on('command', async (data) => {
                const text = data.text;
                if (!text) return;
                
                console.log(`[WebUI] Command received: ${text}`);

                const rawCmd = text.split(' ')[0].replace('/', '').trim().toLowerCase();
                const isControlOrStatus = ['status', 'today', 'help', 'commands', 'cmd', 'start', 'abort', 'stop', 'reset_plan', 'resume_plan', 'coverage', 'view_plan', 'metrics', 'fix', 'build', 'fix_lead', 'build_lead', 'rebuild', 'build_url', 'set_target', 'target', 'audit_sites', 'check_sites', 'qa_sites', 'qa'].includes(rawCmd);
                const isHeavyTask = !text.startsWith('action:') && !isControlOrStatus && text.startsWith('/');

                const busyInfo = this.getBusyStatus();
                if (busyInfo.isBusy && isHeavyTask) {
                    this.emitAndSave({ type: 'user', text });
                    const rejectMsg = `⚠️ *[Command Rejected]* An automated process is currently active:\n` +
                                      `• *Active Task:* \`${busyInfo.reason}\`\n\n` +
                                      `_Please wait for the current run to finish, or send \`/abort\` to halt it before starting a new command._`;
                    this.emitAndSave({ type: 'bot', text: rejectMsg });
                    this.io.emit('process_status', busyInfo);
                    return;
                }

                this.emitAndSave({ type: 'user', text });

                const fakeCtx = {
                    message: { text },
                    chat: { id: 'local-web-ui' },
                    from: { username: 'LocalUser' },
                    reply: async (msg, opts) => {
                        this.emitAndSave({ type: 'bot', text: msg, opts });
                        if (this.syncToTelegramHook) {
                            this.syncToTelegramHook(msg, opts);
                        }
                    },
                    editMessageText: async (msg, opts) => {
                        this.emitAndSave({ type: 'bot', text: msg, opts });
                        if (this.syncToTelegramHook) {
                            this.syncToTelegramHook(msg, opts);
                        }
                    },
                    editMessageReplyMarkup: async () => {},
                    answerCbQuery: async () => {}
                };

                const isQuickQuery = ['status', 'help', 'commands', 'cmd', 'metrics', 'today', 'coverage', 'view_plan', 'set_target', 'target'].includes(rawCmd);
                if (!isQuickQuery && !text.startsWith('action:')) {
                    this.currentRunningTask = text;
                    this.io.emit('process_status', this.getBusyStatus());
                }

                try {
                    let handled = false;
                    const mapsRegex = /(https?:\/\/(?:www\.)?(?:google\.com\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)[^\s]+)/i;
                    const mapsMatch = text.match(mapsRegex);

                    if (mapsMatch) {
                        try {
                            const { instantMapsBuilder } = await import('./engine/instant_maps_builder.js');
                            await instantMapsBuilder.processMapsUrl(mapsMatch[1], {
                                notify: (msg) => fakeCtx.reply(msg),
                                bot: this.telegramBot,
                                chatId: 'local-web-ui'
                            });
                        } catch (mapsErr) {
                            fakeCtx.reply(`❌ Build from URL failed: ${mapsErr.message}`);
                        }
                        handled = true;
                    } else if (text.startsWith('action:')) {
                        const actionName = text.replace('action:', '');
                        try {
                            fakeCtx.callbackQuery = { data: actionName };
                            if (this.commandHandlers['__action']) {
                                await this.commandHandlers['__action'](actionName, fakeCtx);
                                handled = true;
                            }
                        } catch (e) {
                            fakeCtx.reply(`❌ Web UI Action Error: ${e.message}`);
                            handled = true;
                        }
                    } else {
                        const cmdName = (rawCmd === 'stream_scrape') ? 'trigger_stream' : rawCmd;
                        if (this.commandHandlers[cmdName]) {
                            try {
                                await this.commandHandlers[cmdName](fakeCtx);
                            } catch (e) {
                                fakeCtx.reply(`❌ Web UI Error: ${e.message}`);
                            }
                            handled = true;
                        }
                    }
                    
                    if (!handled && text.startsWith('/')) {
                        fakeCtx.reply("Command not recognized by Web UI router.");
                    }
                } finally {
                    if (!isQuickQuery && !text.startsWith('action:')) {
                        this.currentRunningTask = null;
                        this.io.emit('process_status', this.getBusyStatus());
                        this.io.emit('command_finished', { command: text });
                        this.io.emit('queue_updated');
                        this.io.emit('data_updated', { command: text });
                        try {
                            const m = await this.auditLogger.getAnalytics(true);
                            this.io.emit('metrics_update', m);
                        } catch (e) {}
                    }
                }

                // Broadcast updated busy status after triggering
                setTimeout(() => {
                    this.io.emit('process_status', this.getBusyStatus());
                }, 500);
            });

            socket.on('clear_history', () => {
                console.log(`[WebUI] Clear history requested by ${socket.id}`);
                this.clearHistory();
            });

            socket.on('disconnect', () => {
                console.log(`[WebUI] Client disconnected: ${socket.id}`);
            });
        });
    }

    setupApiRoutes() {
        // 0. Authentication Endpoints
        this.app.post('/api/auth/login', (req, res) => {
            const { password } = req.body || {};
            const expected = process.env.ADMIN_PASSWORD || 'arclane2026!';
            if (password && password === expected) {
                res.setHeader('Set-Cookie', `arclane_session=${EXPECTED_AUTH_TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
                return res.json({ success: true, token: EXPECTED_AUTH_TOKEN });
            }
            return res.status(401).json({ success: false, error: 'Invalid admin password' });
        });

        this.app.get('/api/auth/status', (req, res) => {
            const isAuthed = checkAuth(req);
            res.json({ success: true, authenticated: isAuthed });
        });

        this.app.post('/api/auth/logout', (req, res) => {
            res.setHeader('Set-Cookie', 'arclane_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
            res.json({ success: true });
        });

        // Protected API Guard Middleware
        this.app.use('/api', (req, res, next) => {
            if (req.path.startsWith('/auth/')) return next();
            if (!checkAuth(req)) {
                return res.status(401).json({ success: false, error: 'Unauthorized: Admin authentication required.' });
            }
            next();
        });

        // 1. Live Funnel & Sales Metrics API
        this.app.get('/api/analytics', async (req, res) => {
            const metrics = await this.auditLogger.getAnalytics();
            res.json({ success: true, metrics });
        });

        // 1b. Force refresh metrics from CRM Sheet
        this.app.post('/api/refresh-metrics', async (req, res) => {
            const metrics = await this.auditLogger.getAnalytics();
            this.io.emit('metrics_update', metrics);
            res.json({ success: true, metrics });
        });

        // 2. Human Approval Queue API
        this.app.get('/api/approval-queue', (req, res) => {
            const queue = this.approvalQueue.loadQueue();
            res.json({ success: true, queue });
        });

        // 3. Approve a queued message
        this.app.post('/api/approve', (req, res) => {
            const { leadId, editedMessage } = req.body;
            const approved = this.approvalQueue.approve(leadId, 'Dashboard User', editedMessage);
            if (approved) {
                res.json({ success: true, item: approved });
            } else {
                res.status(404).json({ success: false, error: 'Lead not found in queue' });
            }
        });

        // 3b. Approve ALL pending messages in 1 click
        this.app.post('/api/approve-all', (req, res) => {
            const count = this.approvalQueue.approveAll('Dashboard Operator');
            res.json({ success: true, count });
        });

        // 3c. Purge test mock leads
        this.app.post('/api/purge-dummies', (req, res) => {
            const remaining = this.approvalQueue.purgeDummyLeads();
            res.json({ success: true, remaining });
        });

        // 4. Reject a queued message
        this.app.post('/api/reject', (req, res) => {
            const { leadId, reason } = req.body;
            const rejected = this.approvalQueue.reject(leadId, reason);
            res.json({ success: true, item: rejected });
        });

        // 4b. Restore rejected or archived lead back to pending
        this.app.post('/api/restore', (req, res) => {
            const { leadId } = req.body;
            const restored = this.approvalQueue.restore(leadId);
            res.json({ success: true, item: restored });
        });

        // 4c. Update/Customize pitch copy manually
        this.app.post('/api/update-message', (req, res) => {
            const { leadId, message } = req.body;
            const updated = this.approvalQueue.updateMessage(leadId, message);
            res.json({ success: true, item: updated });
        });

        // 4d. Clear all rejected items permanently
        this.app.post('/api/purge-rejected', (req, res) => {
            const remaining = this.approvalQueue.purgeRejected();
            res.json({ success: true, remaining });
        });

        // 5. Active Follow-Up Schedules API
        this.app.get('/api/followups', (req, res) => {
            const schedules = this.followUp.loadSchedules();
            res.json({ success: true, schedules });
        });

        // 5b. Immutable Event Audit Trail API
        this.app.get('/api/audit-logs', (req, res) => {
            const events = this.auditLogger.getLogs(100);
            res.json({ success: true, events });
        });

        // 6. Scheduler Automation Persistent State API
        this.app.get('/api/scheduler/status', (req, res) => {
            let isAutoRunning = true;
            try {
                const statePath = path.join(__dirname, '../plan/engine_state.json');
                if (fs.existsSync(statePath)) {
                    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
                    if (typeof state.isAutoRunning === 'boolean') {
                        isAutoRunning = state.isAutoRunning;
                    }
                }
            } catch (e) {}
            res.json({ success: true, isAutoRunning });
        });

        // 6a. Persistent Photo Policy Strategy API
        this.app.get('/api/photo-policy', (req, res) => {
            res.json({
                success: true,
                mode: photoPolicy.getMode(),
                leadOverrides: photoPolicy.leadOverrides
            });
        });

        this.app.post('/api/photo-policy/toggle', (req, res) => {
            const { mode } = req.body;
            try {
                const updatedMode = photoPolicy.setMode(mode);
                this.io.emit('photo_policy_changed', { mode: updatedMode });
                this.broadcast(`📸 *[Photo Policy]* Global image sourcing set to: \`${updatedMode}\``);
                res.json({ success: true, mode: updatedMode });
            } catch (e) {
                res.status(400).json({ success: false, error: e.message });
            }
        });

        this.app.post('/api/photo-policy/lead-toggle', async (req, res) => {
            const { clientId, source } = req.body;
            try {
                if (!clientId) return res.status(400).json({ success: false, error: 'clientId is required' });
                const updatedSource = photoPolicy.setLeadPhotoOverride(clientId, source);
                
                // Re-build lead website with the updated photo preference
                this.broadcast(`🔄 *[Photo Policy]* Rebuilding Lead #${clientId} with ${updatedSource === 'stock' ? 'Curated Stock' : 'Authentic Maps'} photos...`);
                const builder = new WebsiteBuilder();
                const buildRes = await builder.buildClientWebsite(Number(clientId), true);
                
                this.io.emit('lead_photo_toggled', { clientId, source: updatedSource, deployedUrl: buildRes.deployedUrl });
                res.json({ success: true, clientId, source: updatedSource, deployedUrl: buildRes.deployedUrl });
            } catch (e) {
                res.status(500).json({ success: false, error: e.message });
            }
        });

        this.app.post('/api/scheduler/toggle', async (req, res) => {
            const { isAutoRunning } = req.body;
            try {
                const statePath = path.join(__dirname, '../plan/engine_state.json');
                let state = {};
                if (fs.existsSync(statePath)) {
                    state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
                }
                state.isAutoRunning = !!isAutoRunning;
                state.lastUpdated = new Date().toISOString();
                fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');

                // Broadcast change to all connected clients
                this.io.emit('scheduler_state_changed', { isAutoRunning: state.isAutoRunning });

                // Also trigger internal bot command if registered
                const cmd = state.isAutoRunning ? 'start_auto' : 'pause_auto';
                if (this.commandHandlers[cmd]) {
                    const fakeCtx = {
                        chat: { id: 'local-web-ui' },
                        reply: async (msg) => this.emitAndSave({ type: 'bot', text: msg })
                    };
                    await this.commandHandlers[cmd](fakeCtx);
                }

                res.json({ success: true, isAutoRunning: state.isAutoRunning });
            } catch (e) {
                res.status(500).json({ success: false, error: e.message });
            }
        });

        // 6b. Process & Concurrency Lock Status API
        this.app.get('/api/process/status', (req, res) => {
            res.json({ success: true, ...this.getBusyStatus() });
        });

        // 6c. Persistent LLM Provider Strategy API (Default, OpenRouter, Gemini)
        this.app.get('/api/llm-provider', (req, res) => {
            try {
                const settingsPath = path.join(__dirname, '../scraper/config/settings.json');
                let settings = {};
                if (fs.existsSync(settingsPath)) {
                    settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
                }
                const llm = settings.llm || {};
                const mode = (llm.provider_mode || 'default').toLowerCase();
                const primaryProvider = (llm.primary_provider || (mode === 'openrouter' ? 'openrouter' : 'gemini')).toLowerCase();
                res.json({
                    success: true,
                    mode,
                    primary_provider: primaryProvider,
                    primary_model: llm.primary_model || 'gemini-flash-lite-latest',
                    fallback_models: llm.fallback_models || []
                });
            } catch (e) {
                res.status(500).json({ success: false, error: e.message });
            }
        });

        this.app.post('/api/llm-provider/toggle', (req, res) => {
            const rawMode = req.body.mode || req.body.provider || 'default';
            const mode = String(rawMode).toLowerCase().trim();
            if (!['default', 'openrouter', 'gemini'].includes(mode)) {
                return res.status(400).json({ success: false, error: 'Invalid mode. Allowed: default, openrouter, gemini' });
            }

            try {
                const settingsPath = path.join(__dirname, '../scraper/config/settings.json');
                let settings = {};
                if (fs.existsSync(settingsPath)) {
                    settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
                }
                if (!settings.llm) settings.llm = {};
                settings.llm.provider_mode = mode;
                settings.llm.primary_provider = (mode === 'openrouter' ? 'openrouter' : 'gemini');
                fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 4), 'utf8');

                let modeLabel = 'Default Schema (Gemini Primary + OpenRouter Fallback)';
                if (mode === 'openrouter') {
                    modeLabel = 'OpenRouter (Free Cascade Primary + Gemini Fallback)';
                } else if (mode === 'gemini') {
                    modeLabel = 'Gemini (Strict Gemini Only)';
                }

                this.io.emit('llm_provider_changed', {
                    mode,
                    primary_provider: settings.llm.primary_provider,
                    label: modeLabel
                });
                this.broadcast(`🤖 *[LLM Provider]* Operations switched to: \`${modeLabel}\``);
                res.json({
                    success: true,
                    mode,
                    primary_provider: settings.llm.primary_provider,
                    label: modeLabel
                });
            } catch (e) {
                res.status(500).json({ success: false, error: e.message });
            }
        });

        // 7. Execute Command API (e.g. from UI buttons or scripts)
        this.app.post('/api/command', async (req, res) => {
            const { text } = req.body;
            if (!text) return res.status(400).json({ success: false, error: 'Command text is required' });
            
            console.log(`[WebUI API] Command received: ${text}`);

            const rawCmd = text.split(' ')[0].replace('/', '').trim().toLowerCase();
            const isControlOrStatus = ['status', 'today', 'help', 'start', 'abort', 'stop', 'reset_plan', 'resume_plan', 'coverage', 'view_plan', 'metrics', 'set_target', 'target'].includes(rawCmd);
            const isHeavyTask = !text.startsWith('action:') && !isControlOrStatus && text.startsWith('/');

            const busyInfo = this.getBusyStatus();
            if (busyInfo.isBusy && isHeavyTask) {
                this.emitAndSave({ type: 'user', text });
                const rejectMsg = `⚠️ *[Command Rejected]* An automated process is currently active:\n` +
                                  `• *Active Task:* \`${busyInfo.reason}\`\n\n` +
                                  `_Please wait for the current run to finish, or send \`/abort\` to halt it before starting a new command._`;
                this.emitAndSave({ type: 'bot', text: rejectMsg });
                this.io.emit('process_status', busyInfo);
                return res.status(409).json({ success: false, error: 'Process is currently busy', ...busyInfo });
            }

            this.emitAndSave({ type: 'user', text });

            const fakeCtx = {
                message: { text },
                chat: { id: 'local-web-ui' },
                from: { username: 'LocalUser' },
                reply: async (msg, opts) => {
                    this.emitAndSave({ type: 'bot', text: msg, opts });
                    if (this.syncToTelegramHook) {
                        this.syncToTelegramHook(msg, opts);
                    }
                },
                editMessageText: async (msg, opts) => {
                    this.emitAndSave({ type: 'bot', text: msg, opts });
                    if (this.syncToTelegramHook) {
                        this.syncToTelegramHook(msg, opts);
                    }
                },
                editMessageReplyMarkup: async () => {},
                answerCbQuery: async () => {}
            };

            let handled = false;
            if (text.startsWith('action:')) {
                const actionName = text.replace('action:', '');
                try {
                    fakeCtx.callbackQuery = { data: actionName };
                    if (this.commandHandlers['__action']) {
                        await this.commandHandlers['__action'](actionName, fakeCtx);
                        handled = true;
                    }
                } catch (e) {
                    fakeCtx.reply(`❌ Web UI Action Error: ${e.message}`);
                    handled = true;
                }
            } else {
                const cmdName = text.split(' ')[0].replace('/', '');
                if (this.commandHandlers[cmdName]) {
                    try {
                        await this.commandHandlers[cmdName](fakeCtx);
                    } catch (e) {
                        fakeCtx.reply(`❌ Web UI Error: ${e.message}`);
                    }
                    handled = true;
                }
            }

            res.json({ success: true, handled });
        });

        // 7b. AI Command Assistant API (uses gemini-flash-lite-latest via process.env.API)
        this.app.post('/api/command-assistant', async (req, res) => {
            const { message, history } = req.body || {};
            if (!message || typeof message !== 'string') {
                return res.status(400).json({ success: false, error: 'Message is required' });
            }

            const liveContext = await this.getLiveAssistantContext(message);

            const systemPrompt = `You are the Arclane Controller Bot Command Assistant.
Answer user questions about commands, workflows, and live CRM/bot state concisely and accurately.
Always wrap exact copy-pasteable commands in backticks (e.g. \`/trigger_scrape 'Gyms' 'Patna' 100\`).
Never invent commands that are not listed below.

AVAILABLE CONTROLLER BOT COMMANDS:
- \`/trigger_scrape [query] [city] [count]\` — Scrapes Google Maps leads directly into the Google Sheet CRM WITHOUT building websites. Example: \`/trigger_scrape 'Gyms' 'Patna' 100\`.
  (Important quirk: after scraping finishes, the scraper log prints "Pipeline analysis & website build will begin shortly", which is hardcoded in scraper_runner.js even for scrape-only runs. \`/trigger_scrape\` does NOT auto-build — you must run \`/build {x:y}\` or \`/trigger_analyse <count>\` afterwards.)
- \`/trigger_analyse [maxLeads]\` — Scans the Google Sheet for unbuilt scraped leads, runs AI audit, and builds & deploys sites. Example: \`/trigger_analyse 5\`.
- \`/build <id>\` or \`/build {start:end}\` (aliases: \`/fix\`, \`/fix_lead\`, \`/build_lead\`, \`/rebuild\`) — Builds or rebuilds a specific lead by Client ID or range (max 30 per batch). Examples: \`/build 202\`, \`/build {601:605}\`, \`/fix 601-605\`.
- \`/build_url <maps_url>\` — Scrapes, audits, and builds a site directly from a single Google Maps URL. Example: \`/build_url https://maps.app.goo.gl/...\`.
- \`/run_full [query] [city] [count]\` (alias: \`/trigger_full\`) — Complete 360° pipeline: Scrape -> Audit -> Build -> Deploy -> WhatsApp hook. Example: \`/run_full 'Gyms' 'Patna' 1\`.
- \`/trigger_stream [query] [city] [count]\` (alias: \`/stream_scrape\`) — Real-time concurrent stream scrape & build. Example: \`/trigger_stream 'Gyms' 'Patna' 10\`.
- \`/stream_scrape_vision [query] [locality] [city] [count]\` (aliases: \`/run_vision\`, \`/vision\`) — Vision AI stream scrape & build for a locality. Example: \`/stream_scrape_vision 'Gyms' 'Kankarbagh' 'Patna' 10\`.
- \`/auto_explore [query] [city] [count]\` — Autonomous micro-locality exploration across a city. Example: \`/auto_explore 'Gyms' 'Patna' 33\`.
- \`/trigger_send [count]\` — Dispatches WhatsApp outreach wave to built leads. Example: \`/trigger_send 10\`.
- \`/approve\` or \`/launch\` — Approves and launches queued outreach items.
- \`/audit_sites\` (aliases: \`/check_sites\`, \`/qa_sites\`, \`/qa\`) — Runs QA audit on built websites.
- \`/coverage [niche] [city]\` — Shows micro-locality coverage and lead count. Example: \`/coverage Gyms Patna\`.
- \`/target <number>\` or \`/set_target <number>\` — Dynamically lowers the live scraper target without losing the queue. Example: \`/target 25\`.
- \`/status\` — Live bot status, active task, and schedule.
- \`/today\` — Today's acquisition strategy & target niche.
- \`/view_plan\` or \`/plan\` — Views the current scheduled acquisition plan.
- \`/start_auto\` / \`/pause_auto\` — Starts or pauses the 24/7 autonomous scheduler.
- \`/reset_plan\` (aliases: \`/resume_plan\`, \`/abort_and_resume\`) — Aborts manual task and restores the automated 24/7 plan.
- \`/abort\` or \`/stop\` — Emergency halt for active scrapers and builders.
- \`/llm\` (aliases: \`/model\`, \`/provider\`) — Inspects or switches the active LLM provider/model.
- \`/login\` — Opens headed Chromium for WhatsApp Web QR authentication.
- \`/help\` (aliases: \`/commands\`, \`/cmd\`) — Lists available bot commands.

STANDALONE CRM BOT COMMANDS (src/index.js):
- \`/analyse --range [x:y] - {a,b,c}\` — Runs end-to-end scrape/audit/build for IDs x to y, excluding a,b,c.

WORKFLOW TIP:
If the user wants to scrape 100 leads and only build a handful, tell them to run \`/trigger_scrape 'Gyms' 'Patna' 100\` first, check the assigned Client IDs in the sheet (or in the live context below), and then run \`/build {601:605}\` (or \`/trigger_analyse 5\`).

LIVE SYSTEM & GOOGLE SHEET CONTEXT (as of now):
${liveContext}`;

            const recentHistory = Array.isArray(history)
                ? history.slice(-6).filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
                : [];

            const messages = [
                { role: 'system', content: systemPrompt },
                ...recentHistory,
                { role: 'user', content: message }
            ];

            try {
                let reply;
                let usedModel = 'gemini-flash-lite-latest';
                try {
                    reply = await this.llmClient.callGemini(messages, 'gemini-flash-lite-latest', 30000);
                } catch (geminiErr) {
                    console.warn(`[CommandAssistant] Gemini call failed (${geminiErr.message}), trying fallback...`);
                    reply = await this.llmClient.callOpenRouterWithFallback(messages);
                    usedModel = 'openrouter-fallback';
                }
                res.json({ success: true, reply, model: usedModel });
            } catch (err) {
                console.error('[CommandAssistant] Error:', err.message);
                res.status(500).json({ success: false, error: err.message });
            }
        });

        // 8. Clear Chat History API
        this.app.post('/api/chat/clear', (req, res) => {
            this.clearHistory();
            res.json({ success: true, message: 'Chat history cleared' });
        });

        // 9. Clear All Scraped Places & CRM Leads (Locally & Online)
        this.app.post('/api/clear-places-crm', async (req, res) => {
            try {
                console.log('[WebUI] 🧹 Clear Scraped Places & CRM requested');
                
                // A. Local files
                const placesFiles = [
                    path.join(__dirname, '../scraped_places.txt'),
                    path.join(__dirname, '../scraper/scraped_places.txt')
                ];
                for (const pf of placesFiles) {
                    if (fs.existsSync(pf)) {
                        fs.writeFileSync(pf, '');
                    }
                }

                // Clean reports directory client folders
                const reportsDir = path.join(__dirname, '../reports');
                if (fs.existsSync(reportsDir)) {
                    const entries = fs.readdirSync(reportsDir, { withFileTypes: true });
                    for (const entry of entries) {
                        if (entry.isDirectory() && !entry.name.startsWith('.')) {
                            fs.rmSync(path.join(reportsDir, entry.name), { recursive: true, force: true });
                        }
                    }
                }

                // B. Online CRM Sheet
                let crmDeleted = 0;
                try {
                    const { sheet } = await loadGoogleSheet();
                    crmDeleted = await clearCrmSheet(sheet);
                } catch (sheetErr) {
                    console.error('[WebUI] Google Sheet clear note:', sheetErr.message);
                }

                // Refresh metrics & notify
                try {
                    const m = await this.auditLogger.getAnalytics();
                    this.io.emit('metrics_update', m);
                } catch (e) {}

                this.broadcast(`🧹 *[Admin] All scraped places and CRM leads cleared locally & online!* (${crmDeleted} rows removed from CRM)`);
                res.json({ success: true, crmDeleted });
            } catch (err) {
                console.error('[WebUI] Error in clear-places-crm:', err);
                res.status(500).json({ success: false, error: err.message });
            }
        });

        // 10. Clear Hosted Websites & Reset Agency to Normal Baseline
        this.app.post('/api/clear-hosted-sites', async (req, res) => {
            try {
                console.log('[WebUI] 🧹 Clear Hosted Websites requested');

                // A. Local generated_sites
                const genDir = path.join(__dirname, '../generated_sites');
                if (fs.existsSync(genDir)) {
                    const entries = fs.readdirSync(genDir, { withFileTypes: true });
                    for (const entry of entries) {
                        if (entry.isDirectory()) {
                            fs.rmSync(path.join(genDir, entry.name), { recursive: true, force: true });
                        }
                    }
                }

                // B. Remove hosted sites in web-dev-agency & push baseline to GitHub
                await agencyPublisher.clearHostedWebsites((msg) => this.broadcast(msg));

                // C. Clear hosted domains and reset status in Online CRM
                let crmUpdated = 0;
                try {
                    const { sheet } = await loadGoogleSheet();
                    crmUpdated = await clearHostedCrmFields(sheet);
                } catch (sheetErr) {
                    console.error('[WebUI] CRM hosted fields reset note:', sheetErr.message);
                }

                // Refresh metrics
                try {
                    const m = await this.auditLogger.getAnalytics();
                    this.io.emit('metrics_update', m);
                } catch (e) {}

                this.broadcast(`✅ *[Admin] Hosted websites cleared! Agency website reset to clean baseline. (${crmUpdated} leads updated in CRM)*`);
                res.json({ success: true, crmUpdated });
            } catch (err) {
                console.error('[WebUI] Error in clear-hosted-sites:', err);
                res.status(500).json({ success: false, error: err.message });
            }
        });
    }

    clearHistory() {
        this.history = [];
        this.saveHistory();
        this.io.emit('history', []);
    }

    loadHistory() {
        try {
            if (fs.existsSync(HISTORY_FILE)) {
                const data = fs.readFileSync(HISTORY_FILE, 'utf-8');
                this.history = JSON.parse(data);
            } else {
                this.history = [{
                    type: 'bot',
                    text: 'Welcome to the Local Web UI! I am connected to the Controller Bot.\nYou can send commands directly from here without needing Telegram.',
                    opts: {
                        reply_markup: {
                            inline_keyboard: [[{text:'/start',callback_data:'cmd_start'},{text:'/status',callback_data:'cmd_status'},{text:'/today',callback_data:'cmd_today'}]]
                        }
                    }
                }];
                this.saveHistory();
            }
        } catch (e) {
            console.error('[WebUI] Failed to load history:', e);
            this.history = [];
        }
    }

    saveHistory() {
        try {
            fs.writeFileSync(HISTORY_FILE, JSON.stringify(this.history, null, 2));
        } catch (e) {
            console.error('[WebUI] Failed to save history:', e);
        }
    }

    async emitAndSave(msgObj) {
        this.history.push(msgObj);
        if (this.history.length > 200) {
            this.history = this.history.slice(-200);
        }
        this.saveHistory();
        this.io.emit('message', msgObj);
        try {
            const m = await this.auditLogger.getAnalytics();
            this.io.emit('metrics_update', m);
        } catch (e) {}
    }

    setScheduler(scheduler) {
        this.scheduler = scheduler;
    }

    isBusy() {
        if (!this.scheduler) return false;
        const scraperBusy = Boolean(this.scheduler.scraperRunner && this.scheduler.scraperRunner.isRunning);
        const pipelineBusy = Boolean(this.scheduler.pipelineRunner && this.scheduler.pipelineRunner.isProcessing);
        return scraperBusy || pipelineBusy;
    }

    getBusyStatus() {
        if (this.currentRunningTask) {
            return { isBusy: true, reason: `Active task: ${this.currentRunningTask}` };
        }
        if (!this.scheduler) return { isBusy: false, reason: '' };
        const scraperBusy = Boolean(this.scheduler.scraperRunner && this.scheduler.scraperRunner.isRunning);
        const pipelineBusy = Boolean(this.scheduler.pipelineRunner && this.scheduler.pipelineRunner.isProcessing);
        if (scraperBusy && pipelineBusy) return { isBusy: true, reason: 'Scraping and Website Building actively running' };
        if (scraperBusy) return { isBusy: true, reason: 'Google Maps scraping actively running' };
        if (pipelineBusy) return { isBusy: true, reason: 'Website building & deployment actively running' };
        return { isBusy: false, reason: '' };
    }

    registerCommand(cmd, handler) {
        this.commandHandlers[cmd] = handler;
    }

    registerActionHandler(handler) {
        this.commandHandlers['__action'] = handler;
    }

    async getLiveAssistantContext(userMessage = '') {
        const lines = [];
        const busy = this.getBusyStatus();
        lines.push(`- Process State: ${busy.isBusy ? `BUSY (${busy.reason})` : 'IDLE'}`);

        if (this.scheduler && typeof this.scheduler.getStatus === 'function') {
            try {
                const s = this.scheduler.getStatus();
                lines.push(`- Automation Mode: ${s.isAutoRunning ? 'ACTIVE (24/7)' : 'PAUSED'} | Time (IST): ${s.currentTime} | Focus: ${s.todayFocus}`);
            } catch (e) {}
        }

        const requestedIds = new Set(
            [...String(userMessage).matchAll(/#?(\d{1,5})\b/g)].map(m => parseInt(m[1], 10)).filter(n => n > 0)
        );

        const now = Date.now();
        if (this._sheetContextCache.rows && (now - this._sheetContextCache.ts) < 30000) {
            lines.push(this._formatSheetSummary(this._sheetContextCache.rows, requestedIds));
            return lines.join('\n');
        }

        let compactRows = null;
        try {
            const sheetRes = await Promise.race([
                loadGoogleSheet(),
                new Promise((_, reject) => setTimeout(() => reject(new Error('Sheet timeout')), 3500))
            ]);
            const rows = await sheetRes.sheet.getRows();
            compactRows = rows.map(r => ({
                id: parseInt(r.get('Client ID'), 10) || 0,
                name: r.get('Business Name') || 'Unknown',
                niche: (r.get('Industry/Niche') || '').trim(),
                city: (r.get('City/State') || '').trim(),
                phone: (r.get('Phone/WhatsApp') || '').trim(),
                status: (r.get('Current Status') || '').trim() || 'Scraped',
                priority: (r.get('Priority Level') || '').trim(),
                rating: (r.get('Ratings') || '').trim(),
                reviews: (r.get('Number Of Reviews') || '').trim(),
                timings: (r.get('Timings') || '').trim(),
                address: (r.get('Address') || '').trim(),
                existing: (r.get('Existing Website') || '').trim(),
                hosted: (r.get('Agency Hosted URL') || '').trim(),
                maps: (r.get('Maps URL') || '').trim(),
                notes: (r.get('Notes') || '').trim()
            }));
        } catch (sheetErr) {
            try {
                const exportPath = path.join(__dirname, '../data_exports/crm_leads_latest.json');
                if (fs.existsSync(exportPath)) {
                    const data = JSON.parse(fs.readFileSync(exportPath, 'utf-8'));
                    const arr = Array.isArray(data) ? data : (data.leads || []);
                    compactRows = arr.map(l => ({
                        id: parseInt(l['Client ID'], 10) || 0,
                        name: l['Business Name'] || 'Unknown',
                        niche: (l['Industry/Niche'] || '').trim(),
                        city: (l['City/State'] || '').trim(),
                        phone: (l['Phone/WhatsApp'] || '').trim(),
                        status: (l['Current Status'] || '').trim() || 'Unknown',
                        priority: (l['Priority Level'] || '').trim(),
                        rating: (l['Ratings'] || '').trim(),
                        reviews: (l['Number Of Reviews'] || '').trim(),
                        timings: (l['Timings'] || '').trim(),
                        address: (l['Address'] || '').trim(),
                        existing: (l['Existing Website'] || '').trim(),
                        hosted: (l['Agency Hosted URL'] || '').trim(),
                        maps: (l['Maps URL'] || '').trim(),
                        notes: (l['Notes'] || '').trim()
                    }));
                } else {
                    lines.push(`- Live Google Sheet unavailable (${sheetErr.message})`);
                }
            } catch (e) {
                lines.push(`- Live Google Sheet unavailable (${sheetErr.message})`);
            }
        }

        if (compactRows) {
            this._sheetContextCache = { ts: now, rows: compactRows };
            lines.push(this._formatSheetSummary(compactRows, requestedIds, userMessage));
        }
        return lines.join('\n');
    }

    _formatSheetSummary(rows, requestedIds, userMessage = '') {
        let builtCount = 0;
        let unbuiltCount = 0;
        let noWebsiteCount = 0;
        let maxId = 0;
        const nicheCounts = {};
        const cityCounts = {};
        const idMatches = [];

        for (const r of rows) {
            if (r.id > maxId) maxId = r.id;
            if (r.hosted || /built|sent|closed/i.test(r.status)) builtCount++;
            else unbuiltCount++;
            if (!r.existing) noWebsiteCount++;
            if (r.niche) nicheCounts[r.niche] = (nicheCounts[r.niche] || 0) + 1;
            const shortCity = r.city ? r.city.split('/')[1] || r.city.split('/')[0] : '';
            if (shortCity) cityCounts[shortCity] = (cityCounts[shortCity] || 0) + 1;
            if (requestedIds.has(r.id)) idMatches.push(r);
        }

        const topNiches = Object.entries(nicheCounts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} (${v})`).join(', ');
        const topCities = Object.entries(cityCounts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} (${v})`).join(', ');
        const fmtShort = x => `#${x.id} ${x.name} [${x.niche || 'N/A'} | ${x.status}${x.hosted ? `, URL: ${x.hosted}` : ', Unbuilt'}]`;
        const fmtFull = x => [
            `#ID: ${x.id} | Name: ${x.name}`,
            `  Niche: ${x.niche || 'N/A'} | City: ${x.city || 'N/A'} | Status: ${x.status} | Priority: ${x.priority || 'N/A'}`,
            `  Phone/WA: ${x.phone || 'N/A'} | Rating: ${x.rating || 'N/A'}★ (${x.reviews || 0} reviews)`,
            `  Address: ${x.address || 'N/A'}`,
            `  Timings: ${x.timings || 'N/A'}`,
            `  Existing Website: ${x.existing || 'None'} | Agency URL: ${x.hosted || 'Not Built'}`,
            `  Maps URL: ${x.maps || 'N/A'} | Notes: ${x.notes || 'None'}`
        ].join('\n');

        const stop = new Set(['what', 'which', 'where', 'when', 'how', 'give', 'show', 'find', 'list', 'tell', 'about', 'entire', 'full', 'info', 'details', 'lead', 'leads', 'across', 'sheet', 'from', 'with', 'that', 'this', 'have', 'does', 'link', 'website', 'without', 'only', 'all', 'the', 'and', 'for', 'are', 'its']);
        const qLower = String(userMessage).toLowerCase();
        const tokens = [...new Set(qLower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(t => t.length >= 3 && !stop.has(t)))];
        const wantNoWebsite = /no\s+website|without\s+website|missing\s+website/.test(qLower);
        const wantUnbuilt = /\bunbuilt\b|not\s+built|pending/.test(qLower);
        const wantBuilt = /\bbuilt\b/.test(qLower) && !wantUnbuilt;

        let searchMatches = [];
        if (tokens.length > 0 || wantNoWebsite || wantUnbuilt || wantBuilt) {
            searchMatches = rows
                .map(r => {
                    if (wantNoWebsite && r.existing) return null;
                    if (wantUnbuilt && (r.hosted || /built|sent|closed/i.test(r.status))) return null;
                    if (wantBuilt && !r.hosted && !/built|sent|closed/i.test(r.status)) return null;
                    const hay = `${r.name} ${r.niche} ${r.city} ${r.address} ${r.status}`.toLowerCase();
                    let score = 0;
                    for (const t of tokens) {
                        if (hay.includes(t)) score++;
                    }
                    if (tokens.length > 0 && score === 0) return null;
                    return { r, score };
                })
                .filter(Boolean)
                .sort((a, b) => b.score - a.score || b.r.id - a.r.id)
                .map(x => x.r);
        }

        const tail = rows.slice(-5).map(fmtShort).join('; ');
        const parts = [
            `- Live Google Sheet Overview: ${rows.length} total leads | Highest Client ID: #${maxId} | Built: ${builtCount} | Unbuilt: ${unbuiltCount} | No Existing Website: ${noWebsiteCount}`,
            `- Top Niches: ${topNiches || 'N/A'}`,
            `- Top Cities: ${topCities || 'N/A'}`,
            `- Latest 5 Leads: ${tail || 'None'}`
        ];

        const fullLeads = idMatches.length > 0
            ? idMatches.slice(0, 3)
            : (searchMatches.length > 0 && searchMatches.length <= 3 ? searchMatches : []);
        if (fullLeads.length > 0) {
            parts.push(`- Full Lead Details:\n${fullLeads.map(fmtFull).join('\n')}`);
        }
        if (searchMatches.length > 0) {
            parts.push(`- Sheet Search Matches (${searchMatches.length} total found, showing top ${Math.min(15, searchMatches.length)}):\n  ${searchMatches.slice(0, 15).map(fmtShort).join('\n  ')}`);
        }
        return parts.join('\n');
    }

    start() {
        this.server.listen(this.port, () => {
            console.log(`==================================================`);
            console.log(`[WebUI] 🌐 Sales OS & Controller running at: http://localhost:${this.port}`);
            console.log(`==================================================`);
        });
    }

    broadcast(text, opts = {}) {
        this.emitAndSave({ type: 'bot', text, opts });
    }
}

export const webUI = new WebUIServer();
