import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";
import makeWASocket, { 
    DisconnectReason, 
    useMultiFileAuthState, 
    fetchLatestBaileysVersion,
    makeCacheableSignalKeyStore,
    delay
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import QRCode from "qrcode";
import pino from "pino";
import fs from "fs";
import multer from "multer";

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = path.join(process.cwd(), 'public/uploads');
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        cb(null, dir);
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + '-' + file.originalname);
    }
});
const upload = multer({ storage });

async function startServer() {
    const app = express();
    const httpServer = createServer(app);
    const io = new Server(httpServer, {
        cors: {
            origin: "*",
            methods: ["GET", "POST"],
            credentials: true
        },
        allowEIO3: true,
        transports: ['websocket', 'polling']
    });

    const PORT = Number(process.env.PORT) || 3000;
    app.use(express.json());
    app.use('/uploads', express.static(path.join(process.cwd(), 'public/uploads')));

    // Health check for Railway/Cloud Run
    app.get("/api/health", (req, res) => {
        res.json({ status: "ok", timestamp: new Date().toISOString() });
    });

    // WhatsApp logic
    let sock: any = null;
    let qrCode: string | null = null;
    let pairingCode: string | null = null;
    let connectionStatus: 'connecting' | 'open' | 'close' | 'qr' = 'close';
    let isConnecting = false;
    
    // Auto-responses storage
    const DATA_DIR = path.join(process.cwd(), 'data');
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    
    const RESPONSES_FILE = path.join(DATA_DIR, 'auto_responses.json');
    let autoResponses: any[] = [];
    
    if (fs.existsSync(RESPONSES_FILE)) {
        try {
            autoResponses = JSON.parse(fs.readFileSync(RESPONSES_FILE, 'utf-8')).map((r: any) => ({
                ...r,
                active: r.active !== undefined ? r.active : true
            }));
        } catch (e) {
            console.error('Erro ao ler arquivo de auto-respostas:', e);
            autoResponses = [];
        }
    }

    const saveResponses = () => {
        try {
            fs.writeFileSync(RESPONSES_FILE, JSON.stringify(autoResponses, null, 2));
        } catch (e) {
            console.error('Erro ao salvar auto-respostas:', e);
        }
    };

    const AUTH_DIR = path.join(process.cwd(), 'auth_info_baileys');

    const connectToWhatsApp = async () => {
        if (isConnecting) return;
        isConnecting = true;
        
        try {
            if (!fs.existsSync(AUTH_DIR)) {
                fs.mkdirSync(AUTH_DIR, { recursive: true });
            }

            const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
            const { version } = await fetchLatestBaileysVersion();
            
            sock = makeWASocket({
                version,
                logger: pino({ level: 'silent' }),
                printQRInTerminal: false,
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
                },
                browser: ["Kabot", "Chrome", "1.0.0"],
                connectTimeoutMs: 60000,
                qrTimeout: 120000
            });

            sock.ev.on('creds.update', saveCreds);

            sock.ev.on('connection.update', async (update: any) => {
                const { connection, lastDisconnect, qr } = update;
                
                if (qr) {
                    try {
                        qrCode = await QRCode.toDataURL(qr);
                        connectionStatus = 'qr';
                        io.emit('qr', qrCode);
                    } catch (err) {
                        console.error('Erro ao converter QR Code:', err);
                    }
                }

                if (connection === 'close') {
                    isConnecting = false;
                    const error = (lastDisconnect?.error as Boom);
                    const statusCode = error?.output?.statusCode;
                    
                    connectionStatus = 'close';
                    qrCode = null;
                    pairingCode = null;
                    io.emit('status', 'disconnected');

                    if (statusCode !== DisconnectReason.loggedOut) {
                        console.log('Reconectando em 5 segundos...');
                        setTimeout(connectToWhatsApp, 5000);
                    } else {
                        console.log('Desconectado manualmente. Limpando sessão...');
                        if (fs.existsSync(AUTH_DIR)) {
                            fs.rmSync(AUTH_DIR, { recursive: true, force: true });
                        }
                        setTimeout(connectToWhatsApp, 2000);
                    }
                } else if (connection === 'open') {
                    isConnecting = false;
                    connectionStatus = 'open';
                    qrCode = null;
                    pairingCode = null;
                    io.emit('status', 'connected');
                }
            });

            // Listen for incoming messages for auto-response
            sock.ev.on('messages.upsert', async (m: any) => {
                if (m.type !== 'notify') return;
                
                for (const msg of m.messages) {
                    if (msg.key.fromMe) continue;
                    
                    const remoteJid = msg.key.remoteJid;
                    const text = msg.message?.conversation || 
                                 msg.message?.extendedTextMessage?.text || 
                                 msg.message?.buttonsResponseMessage?.selectedButtonId || 
                                 "";

                    if (!text) continue;

                    // Check for matches in auto-responses
                    for (const response of autoResponses) {
                        if (response.active === false) continue;
                        
                        const trigger = response.trigger.toLowerCase();
                        const incoming = text.toLowerCase();
                        
                        if (incoming.includes(trigger)) {
                            console.log(`Auto-responding to ${remoteJid} for trigger "${trigger}"`);
                            
                            try {
                                if (response.mediaPath) {
                                    const filePath = path.join(process.cwd(), response.mediaPath);
                                    const buffer = fs.readFileSync(filePath);
                                    const mimeType = response.mimeType;
                                    
                                    if (mimeType.startsWith('image/')) {
                                        await sock.sendMessage(remoteJid, { image: buffer, caption: response.message });
                                    } else if (mimeType.startsWith('video/')) {
                                        await sock.sendMessage(remoteJid, { video: buffer, caption: response.message });
                                    } else if (mimeType.startsWith('audio/')) {
                                        await sock.sendMessage(remoteJid, { audio: buffer, ptt: true });
                                    }
                                } else {
                                    await sock.sendMessage(remoteJid, { text: response.message });
                                }
                            } catch (err) {
                                console.error("Failed to send auto-response:", err);
                            }
                            break; // Only one response per message
                        }
                    }
                }
            });

        } catch (err) {
            isConnecting = false;
            console.error('Erro crítico ao iniciar WhatsApp:', err);
            setTimeout(connectToWhatsApp, 10000);
        }
    };

    connectToWhatsApp();

    setInterval(() => {
        if (sock) {
            console.log('Status do Socket WhatsApp:', sock.user ? `Conectado como ${sock.user.id}` : 'Aguardando conexão...');
        } else {
            console.log('Socket WhatsApp não inicializado');
        }
    }, 30000);

    // Auto-responses API
    app.get("/api/auto-responses", (req, res) => {
        res.json(autoResponses);
    });

    app.post("/api/auto-responses", upload.single('media'), (req, res) => {
        const { trigger, message } = req.body;
        const file = req.file;

        const newResponse = {
            id: Date.now().toString(),
            trigger,
            message,
            mediaPath: file ? `public/uploads/${file.filename}` : null,
            mimeType: file ? file.mimetype : null,
            fileName: file ? file.originalname : null,
            active: true
        };

        autoResponses.push(newResponse);
        saveResponses();
        res.json(newResponse);
    });

    app.patch("/api/auto-responses/:id/toggle", (req, res) => {
        const { id } = req.params;
        const index = autoResponses.findIndex(r => r.id === id);
        if (index !== -1) {
            autoResponses[index].active = !autoResponses[index].active;
            saveResponses();
            res.json(autoResponses[index]);
        } else {
            res.status(404).json({ error: "Not found" });
        }
    });

    app.delete("/api/auto-responses/:id", (req, res) => {
        const { id } = req.params;
        const index = autoResponses.findIndex(r => r.id === id);
        if (index !== -1) {
            const response = autoResponses[index];
            if (response.mediaPath && fs.existsSync(response.mediaPath)) {
                fs.unlinkSync(response.mediaPath);
            }
            autoResponses.splice(index, 1);
            saveResponses();
        }
        res.json({ success: true });
    });

    app.get("/api/status", (req, res) => {
        res.json({ 
            status: connectionStatus, 
            qr: qrCode,
            pairingCode: pairingCode
        });
    });

    app.post("/api/pair", async (req, res) => {
        const { phoneNumber } = req.body;
        if (!phoneNumber) return res.status(400).json({ error: "Phone number is required" });
        if (!sock) return res.status(500).json({ error: "Socket not initialized" });
        
        try {
            const code = await sock.requestPairingCode(phoneNumber.replace(/\D/g, ''));
            pairingCode = code;
            io.emit('pairing-code', code);
            res.json({ code });
        } catch (error) {
            console.error("Error requesting pairing code:", error);
            res.status(500).json({ error: "Failed to request pairing code" });
        }
    });

    app.post("/api/logout", async (req, res) => {
        try {
            if (sock) {
                try {
                    await sock.logout();
                } catch (e) {
                    console.error('Erro ao fazer logout do socket:', e);
                }
            }
            
            if (fs.existsSync(AUTH_DIR)) {
                fs.rmSync(AUTH_DIR, { recursive: true, force: true });
            }
            
            qrCode = null;
            pairingCode = null;
            connectionStatus = 'close';
            
            connectToWhatsApp();
            res.json({ success: true });
        } catch (error) {
            console.error('Erro no endpoint de logout:', error);
            res.status(500).json({ error: "Logout failed" });
        }
    });

    app.post("/api/reconnect", (req, res) => {
        connectToWhatsApp();
        res.json({ success: true });
    });

    // Socket.io connection
    io.on('connection', (socket) => {
        console.log(`Novo cliente socket conectado: ${socket.id}`);
        socket.emit('status', connectionStatus === 'open' ? 'connected' : 'disconnected');
        if (qrCode) socket.emit('qr', qrCode);
        if (pairingCode) socket.emit('pairing-code', pairingCode);

        socket.on('disconnect', () => {
            console.log(`Cliente socket desconectado: ${socket.id}`);
        });
    });

    // Vite middleware
    if (process.env.NODE_ENV !== "production") {
        const vite = await createViteServer({
            server: { middlewareMode: true },
            appType: "spa",
        });
        app.use(vite.middlewares);
    } else {
        const distPath = path.join(process.cwd(), 'dist');
        app.use(express.static(distPath));
        app.get('*', (req, res) => {
            res.sendFile(path.join(distPath, 'index.html'));
        });
    }

    httpServer.listen(PORT, "0.0.0.0", () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
}

startServer();
