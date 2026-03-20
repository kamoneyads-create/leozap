import React, { useState, useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { 
  QrCode, 
  Send, 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  MessageSquare, 
  Users, 
  Play, 
  Pause,
  Trash2,
  Plus,
  LogOut,
  Zap,
  Image as ImageIcon,
  Video,
  Mic,
  File as FileIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface AutoResponse {
  id: string;
  trigger: string;
  message: string;
  mediaPath: string | null;
  mimeType: string | null;
  fileName: string | null;
  active: boolean;
}

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [connectionMethod, setConnectionMethod] = useState<'qr' | 'pairing'>('qr');
  const [status, setStatus] = useState<'connected' | 'disconnected' | 'connecting'>('connecting');
  const [isPairing, setIsPairing] = useState(false);
  
  // Auto-Response State
  const [autoResponses, setAutoResponses] = useState<AutoResponse[]>([]);
  const [triggerInput, setTriggerInput] = useState('');
  const [autoMsgInput, setAutoMsgInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    const newSocket = io(window.location.origin, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    });
    setSocket(newSocket);

    newSocket.on('connect', () => {
      console.log('Socket conectado com sucesso');
    });

    newSocket.on('connect_error', (err) => {
      console.error('Erro na conexão do socket:', err);
    });

    newSocket.on('qr', (qr: string) => {
      setQrCode(qr);
      setPairingCode(null);
      setStatus('disconnected');
    });

    newSocket.on('pairing-code', (code: string) => {
      setPairingCode(code);
      setQrCode(null);
      setStatus('disconnected');
    });

    newSocket.on('status', (newStatus: 'connected' | 'disconnected') => {
      setStatus(newStatus);
      if (newStatus === 'connected') {
        setQrCode(null);
        setPairingCode(null);
      }
    });

    // Initial status check
    fetch('/api/status')
      .then(res => res.json())
      .then(data => {
        if (data.status === 'open') setStatus('connected');
        if (data.qr) setQrCode(data.qr);
        if (data.pairingCode) setPairingCode(data.pairingCode);
      });

    // Load auto-responses
    fetch('/api/auto-responses')
      .then(res => res.json())
      .then(data => setAutoResponses(data));

    return () => {
      newSocket.close();
    };
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/logout', { method: 'POST' });
      setStatus('disconnected');
      setQrCode(null);
      setPairingCode(null);
    } catch (error) {
      console.error('Logout falhou', error);
    }
  };

  const handlePairingRequest = async () => {
    if (!phoneNumber) return;
    setIsPairing(true);
    try {
      const res = await fetch('/api/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber })
      });
      const data = await res.json();
      if (data.code) setPairingCode(data.code);
    } catch (error) {
      console.error('Erro ao solicitar código de pareamento', error);
    } finally {
      setIsPairing(false);
    }
  };

  // Auto-Response Actions
  const addAutoResponse = async () => {
    if (!triggerInput || !autoMsgInput) return;
    setIsUploading(true);
    
    const formData = new FormData();
    formData.append('trigger', triggerInput);
    formData.append('message', autoMsgInput);
    if (selectedFile) {
      formData.append('media', selectedFile);
    }

    try {
      const response = await fetch('/api/auto-responses', {
        method: 'POST',
        body: formData
      });
      const data = await response.json();
      setAutoResponses([...autoResponses, data]);
      setTriggerInput('');
      setAutoMsgInput('');
      setSelectedFile(null);
    } catch (error) {
      console.error('Erro ao adicionar auto-resposta', error);
    } finally {
      setIsUploading(false);
    }
  };

  const deleteAutoResponse = async (id: string) => {
    try {
      await fetch(`/api/auto-responses/${id}`, { method: 'DELETE' });
      setAutoResponses(autoResponses.filter(r => r.id !== id));
    } catch (error) {
      console.error('Erro ao deletar auto-resposta', error);
    }
  };

  const toggleAutoResponse = async (id: string) => {
    try {
      const res = await fetch(`/api/auto-responses/${id}/toggle`, { method: 'PATCH' });
      const updated = await res.json();
      setAutoResponses(prev => prev.map(r => r.id === id ? updated : r));
    } catch (error) {
      console.error('Erro ao alternar auto-resposta', error);
    }
  };

  const handleReset = async () => {
    if (!window.confirm('Isso irá limpar os dados da sessão atual. Deseja continuar?')) return;
    try {
      await fetch('/api/logout', { method: 'POST' });
      setStatus('disconnected');
      setQrCode(null);
      setPairingCode(null);
      setPhoneNumber('');
    } catch (error) {
      console.error('Reset falhou', error);
    }
  };

  const refreshStatus = async () => {
    try {
      if (status !== 'connected') {
        await fetch('/api/reconnect', { method: 'POST' });
      }
      const res = await fetch('/api/status');
      const data = await res.json();
      if (data.status === 'open') setStatus('connected');
      else setStatus('disconnected');
      if (data.qr) setQrCode(data.qr);
      if (data.pairingCode) setPairingCode(data.pairingCode);
    } catch (error) {
      console.error('Erro ao atualizar status', error);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 font-sans">
      {/* Header */}
      <header className="border-b border-zinc-200 bg-white sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center text-white">
              <MessageSquare size={18} />
            </div>
            <h1 className="font-semibold text-lg tracking-tight text-emerald-600">Kabot</h1>
          </div>
          
          <div className="flex items-center gap-6">
            <div className={`flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium ${
              status === 'connected' ? 'bg-emerald-100 text-emerald-700' : 'bg-zinc-100 text-zinc-600'
            }`}>
              <div className={`w-1.5 h-1.5 rounded-full ${
                status === 'connected' ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-400'
              }`} />
              {status === 'connected' ? 'Conectado' : 'Desconectado'}
            </div>
            {status === 'connected' && (
              <button onClick={handleLogout} className="p-2 text-zinc-400 hover:text-red-500 transition-colors" title="Sair">
                <LogOut size={18} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-8 grid grid-cols-1 md:grid-cols-12 gap-8">
        {/* Left Column: Connection & Setup */}
        <div className="md:col-span-5 space-y-6">
          {/* Connection Card */}
          <section className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">Conexão</h2>
              <div className="flex items-center gap-2">
                <button 
                  onClick={refreshStatus}
                  className="p-1.5 text-zinc-400 hover:text-emerald-600 transition-colors bg-zinc-100 rounded-lg"
                  title="Atualizar Status"
                >
                  <Loader2 size={14} className={status === 'connecting' ? 'animate-spin' : ''} />
                </button>
                {status !== 'connected' && (
                  <div className="flex bg-zinc-100 p-1 rounded-lg">
                  <button 
                    onClick={() => setConnectionMethod('qr')}
                    className={`px-3 py-1 text-[10px] font-bold uppercase tracking-tight rounded-md transition-all ${
                      connectionMethod === 'qr' ? 'bg-white text-emerald-600 shadow-sm' : 'text-zinc-400 hover:text-zinc-600'
                    }`}
                  >
                    QR Code
                  </button>
                  <button 
                    onClick={() => setConnectionMethod('pairing')}
                    className={`px-3 py-1 text-[10px] font-bold uppercase tracking-tight rounded-md transition-all ${
                      connectionMethod === 'pairing' ? 'bg-white text-emerald-600 shadow-sm' : 'text-zinc-400 hover:text-zinc-600'
                    }`}
                  >
                    Número
                  </button>
                </div>
              )}
            </div>
          </div>

          {status !== 'connected' ? (
              <div className="flex flex-col items-center justify-center py-4 space-y-4">
                {connectionMethod === 'qr' ? (
                  <>
                    {qrCode ? (
                      <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="p-4 bg-white border border-zinc-200 rounded-xl shadow-inner">
                        <img src={qrCode} alt="WhatsApp QR Code" className="w-48 h-48" />
                      </motion.div>
                    ) : (
                      <div className="w-48 h-48 bg-zinc-100 rounded-xl flex flex-col items-center justify-center text-zinc-400">
                        <Loader2 className="animate-spin mb-2" />
                        <span className="text-xs text-center">Gerando QR Code...</span>
                      </div>
                    )}
                    <p className="text-xs text-center text-zinc-500 max-w-[200px]">Abra o WhatsApp no seu celular e escaneie o código.</p>
                  </>
                ) : (
                  <div className="w-full space-y-4">
                    {pairingCode ? (
                      <div className="flex flex-col items-center space-y-4 py-4">
                        <div className="flex gap-2">
                          {pairingCode.split('').map((char, i) => (
                            <div key={i} className="w-8 h-10 bg-zinc-100 border border-zinc-200 rounded-lg flex items-center justify-center font-mono font-bold text-lg text-emerald-600">
                              {char}
                            </div>
                          ))}
                        </div>
                        <p className="text-xs text-center text-zinc-500">Insira este código no seu WhatsApp (Aparelhos Conectados &gt; Conectar com número de telefone).</p>
                        <button 
                          onClick={() => { setPairingCode(null); setPhoneNumber(''); }}
                          className="text-[10px] text-zinc-400 hover:text-zinc-600 underline"
                        >
                          Tentar outro número
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-[10px] font-bold uppercase tracking-tight text-zinc-400 mb-1.5 ml-1">Número do WhatsApp</label>
                          <input 
                            type="text" 
                            value={phoneNumber} 
                            onChange={(e) => setPhoneNumber(e.target.value)} 
                            placeholder="Ex: 5511999999999" 
                            className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all" 
                          />
                          <p className="text-[10px] text-zinc-400 mt-1.5 ml-1">Inclua o código do país (DDI) e o DDD.</p>
                        </div>
                        <button 
                          onClick={handlePairingRequest} 
                          disabled={!phoneNumber || isPairing}
                          className="w-full py-2.5 bg-emerald-600 text-white rounded-xl font-medium text-sm hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {isPairing ? <Loader2 className="animate-spin" size={16} /> : <Zap size={16} />}
                          Gerar Código
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-8 space-y-3">
                <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center text-emerald-600">
                  <CheckCircle2 size={32} />
                </div>
                <p className="font-medium">Conta Vinculada</p>
              </div>
            )}
          </section>

          {/* Setup Form Card */}
          <section className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400 mb-4">
              Nova Auto-Resposta
            </h2>
            
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-500 mb-1.5">Gatilho (Palavra-chave do Anúncio)</label>
                <input type="text" value={triggerInput} onChange={(e) => setTriggerInput(e.target.value)} placeholder="Ex: Tenho interesse" className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all" />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {['Tenho interesse', 'Quero saber mais', 'Vi isso no Facebook', 'Preço'].map(sug => (
                    <button key={sug} onClick={() => setTriggerInput(sug)} className="text-[10px] bg-zinc-100 hover:bg-zinc-200 text-zinc-600 px-2 py-0.5 rounded-full transition-colors">
                      {sug}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-500 mb-1.5">Mensagem de Resposta</label>
                <textarea value={autoMsgInput} onChange={(e) => setAutoMsgInput(e.target.value)} placeholder="Olá! Como posso ajudar?" className="w-full h-24 px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all resize-none" />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-500 mb-1.5">Anexo (Foto, Vídeo ou Áudio)</label>
                <div className="flex items-center gap-2">
                  <label className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-zinc-50 border border-dashed border-zinc-300 rounded-xl cursor-pointer hover:bg-zinc-100 transition-all">
                    <input type="file" className="hidden" onChange={(e) => setSelectedFile(e.target.files?.[0] || null)} accept="image/*,video/*,audio/*" />
                    {selectedFile ? <span className="text-xs truncate max-w-[150px]">{selectedFile.name}</span> : <><ImageIcon size={16} className="text-zinc-400" /> <span className="text-xs text-zinc-400">Selecionar arquivo</span></>}
                  </label>
                  {selectedFile && <button onClick={() => setSelectedFile(null)} className="p-2 text-red-500 hover:bg-red-50 rounded-lg"><Trash2 size={16} /></button>}
                </div>
              </div>
              <button onClick={addAutoResponse} disabled={!triggerInput || !autoMsgInput || isUploading} className="w-full py-3 bg-emerald-600 text-white rounded-xl font-medium text-sm hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2">
                {isUploading ? <Loader2 className="animate-spin" size={18} /> : <Zap size={18} />}
                Salvar Auto-Resposta
              </button>
            </div>
          </section>
        </div>

        {/* Right Column: Tasks/Responses List */}
        <div className="md:col-span-7 space-y-6">
          <section className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-sm min-h-[400px]">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
                Auto-Respostas Configuradas
              </h2>
              <span className="text-xs bg-zinc-100 px-2 py-1 rounded text-zinc-500 font-mono">
                {`${autoResponses.filter(r => r.active).length}/${autoResponses.length}`}
              </span>
            </div>

            <div className="space-y-4">
              <AnimatePresence mode="popLayout">
                {autoResponses.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-20 text-zinc-400">
                    <Zap size={48} strokeWidth={1} className="mb-4 opacity-20" />
                    <p className="text-sm">Nenhuma auto-resposta configurada</p>
                  </div>
                ) : (
                  autoResponses.map((res) => (
                    <motion.div key={res.id} layout initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} className={`p-4 border border-zinc-100 rounded-xl bg-zinc-50/50 transition-opacity ${!res.active ? 'opacity-50 grayscale-[0.5]' : ''}`}>
                      <div className="flex items-start justify-between">
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold uppercase tracking-tight text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">Gatilho</span>
                            <span className="text-sm font-semibold">"{res.trigger}"</span>
                          </div>
                          <p className="text-xs text-zinc-600">{res.message}</p>
                          {res.mediaPath && (
                            <div className="space-y-2">
                              <div className="flex items-center gap-2 text-[10px] text-zinc-400 bg-white border border-zinc-100 px-2 py-1 rounded-lg w-fit">
                                {res.mimeType?.startsWith('image/') ? <ImageIcon size={12} /> : res.mimeType?.startsWith('video/') ? <Video size={12} /> : <Mic size={12} />}
                                <span>{res.fileName}</span>
                              </div>
                              {res.mimeType?.startsWith('image/') && (
                                <img 
                                  src={`/${res.mediaPath.replace('public/', '')}`} 
                                  alt="Preview" 
                                  className="w-24 h-24 object-cover rounded-lg border border-zinc-200"
                                  referrerPolicy="no-referrer"
                                />
                              )}
                              {res.mimeType?.startsWith('video/') && (
                                <video 
                                  src={`/${res.mediaPath.replace('public/', '')}`} 
                                  className="w-48 aspect-video object-cover rounded-lg border border-zinc-200"
                                  controls
                                />
                              )}
                              {res.mimeType?.startsWith('audio/') && (
                                <audio 
                                  src={`/${res.mediaPath.replace('public/', '')}`} 
                                  className="w-full h-8"
                                  controls
                                />
                              )}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button 
                            onClick={() => toggleAutoResponse(res.id)} 
                            className={`p-2 rounded-lg transition-colors ${res.active ? 'text-emerald-600 hover:bg-emerald-50' : 'text-zinc-400 hover:bg-zinc-100'}`}
                            title={res.active ? 'Desativar' : 'Ativar'}
                          >
                            <Zap size={18} fill={res.active ? "currentColor" : "none"} />
                          </button>
                          <button onClick={() => deleteAutoResponse(res.id)} className="p-2 text-zinc-400 hover:text-red-500 hover:bg-red-50 rounded-lg"><Trash2 size={18} /></button>
                        </div>
                      </div>
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
