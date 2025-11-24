// Apple Design System & Coze Core Logic (Fixed Context Version)

// --- 1. 配置区域 ---
const COZE_CONFIG = {
    token: 'pat_Rrem3Zr2B8WALwRpGaV5cdEH09SIugnNH2ytnt2QEPpV8gpWNcdsHgX6QiRDjolM',
    botId: '7574309666847899674',
    baseUrl: 'https://api.coze.cn/v3/chat'
};

// --- 2. 身份与会话管理 (关键修改) ---
// 获取用户ID（保持不变）
function getStableUserId() {
    let uid = localStorage.getItem('app_user_id');
    if (!uid) {
        uid = 'user_' + Date.now().toString(36) + Math.random().toString(36).substr(2);
        localStorage.setItem('app_user_id', uid);
    }
    return uid;
}

// 🔥 新增：获取会话ID (让智能体拥有记忆的关键)
function getConversationId() {
    let convId = localStorage.getItem('app_conversation_id');
    // 如果没有会话ID，或者用户想开启新对话（逻辑可扩展），这里先只负责读取
    // 注意：Coze API 首次调用不需要传ID，它会返回一个。
    // 但为了简单起见，我们首次为空，让API生成，后续我们保存API返回的ID（在handleSend里处理）
    return convId || ""; 
}

// --- 3. 初始化逻辑 ---
document.addEventListener('DOMContentLoaded', () => {
    loadChatHistory(); 
    console.log("Current UserID:", getStableUserId()); 
    console.log("Current ConvID:", getConversationId());

    // 导航栏滚动特效
    window.addEventListener('scroll', () => {
        const nav = document.getElementById('navbar');
        if (nav) {
            if (window.scrollY > 50) {
                nav.classList.add('glass-nav', 'border-gray-200');
                nav.classList.remove('border-transparent');
            } else {
                nav.classList.remove('glass-nav', 'border-gray-200');
                nav.classList.add('border-transparent');
            }
        }
    });
});

const chatContainer = document.getElementById('chat-container');
const userInput = document.getElementById('user-input');
const sendBtn = document.getElementById('send-btn');

if (userInput) {
    userInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') handleSend(); });
}

// --- 4. 核心发送逻辑 (增强版) ---
// --- 4. 核心发送逻辑 (修复版：适配 Coze V3 协议) ---
// --- 替换 main.js 中的 handleSend 函数 ---
async function handleSend(txt = null) {
    const text = txt || userInput.value.trim();
    if (!text) return;

    if (!txt) userInput.value = '';
    userInput.disabled = true;
    sendBtn.disabled = true;
    
    document.querySelectorAll('.suggestion-chips').forEach(el => el.remove());
    appendMessage(text, 'user');
    saveToHistory('user', text);

    const loadingId = appendMessage('<i class="fa-solid fa-circle-notch fa-spin mr-2"></i>正在思考...', 'bot');
    const botMsgDiv = document.getElementById(loadingId);
    
    let fullText = ""; 
    let buffer = ""; 

    try {
        const uid = getStableUserId();
        // 🔥 关键点1：每次发送前，必须从硬盘读取最新的会话ID
        const convId = localStorage.getItem('app_conversation_id') || "";
        console.log("本次发送使用的会话ID:", convId); // 调试日志

        // 修改提示词：强调去“历史记录”里找数据，而不是只看当前这句话
        let finalPrompt = text;
        const systemInstruction = `(Hidden System Instruction: 1. Search CONTEXT HISTORY for user's physical stats (Height/Weight/Goal). 2. If stats exist in history, USE THEM directly, DO NOT ask again. 3. If user asks for "Diet Plan", only output diet info based on known stats.)`;
        finalPrompt = `${text} \n\n ${systemInstruction}`;

        const payload = {
            bot_id: COZE_CONFIG.botId,
            user_id: uid, 
            stream: true,
            auto_save_history: true,
            additional_messages: [
                { role: 'user', content: finalPrompt, content_type: 'text' }
            ]
        };

        if (convId) payload.conversation_id = convId;

        const response = await fetch(COZE_CONFIG.baseUrl, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${COZE_CONFIG.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop(); 

            for (const line of lines) {
                if (line.startsWith('data:')) {
                    const jsonStr = line.substring(5).trim();
                    if (jsonStr === '[DONE]') continue;

                    try {
                        const data = JSON.parse(jsonStr);

                        // 🔥 关键点2：暴力保存会话ID
                        // 只要 API 返回了 ID，就立刻存起来，不管之前有没有
                        if (data.conversation_id) {
                            const oldId = localStorage.getItem('app_conversation_id');
                            if (oldId !== data.conversation_id) {
                                console.log("🔥 捕获并更新会话ID:", data.conversation_id);
                                localStorage.setItem('app_conversation_id', data.conversation_id);
                            }
                        }

                        if (data.type === 'answer' && data.content) {
                            if (!data.time_cost) {
                                fullText += data.content;
                            } else {
                                fullText = data.content; 
                            }
                            safeRender(botMsgDiv, fullText);
                        }
                        else if (data.type === 'function_call' && fullText === "") {
                             botMsgDiv.innerHTML = '<i class="fa-solid fa-magnifying-glass fa-bounce mr-2"></i>正在检索数据库...';
                        }
                        else if (data.type === 'follow_up' && data.content) {
                            setTimeout(() => renderSuggestions([data.content]), 500);
                        }

                    } catch (e) { }
                }
            }
        }
        
        if (fullText) saveToHistory('bot', fullText);

    } catch (error) {
        console.error(error);
        botMsgDiv.innerHTML = `<span class="text-red-500">连接断开</span>: ${error.message}`;
    } finally {
        userInput.disabled = false;
        sendBtn.disabled = false;
        if(!txt) userInput.focus();
    }
}

// 🔥 新增：安全渲染函数 (防止 marked 报错导致白屏)
function safeRender(element, text) {
    try {
        if (typeof marked !== 'undefined') {
            element.innerHTML = marked.parse(text);
        } else {
            // 如果 marked 没加载出来，直接显示文本，保证不白屏
            element.innerText = text; 
        }
    } catch (e) {
        element.innerText = text; // 渲染出错降级为纯文本
    }
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

// 渲染建议气泡函数 (保持不变)
function renderSuggestions(suggestions) {
    const div = document.createElement('div');
    div.className = 'suggestion-chips flex flex-wrap gap-2 mt-2 ml-10 mb-4 animate-fade-in';
    suggestions.forEach(text => {
        const btn = document.createElement('button');
        btn.className = 'text-xs bg-white border border-gray-200 text-gray-600 px-3 py-1.5 rounded-full hover:bg-gray-50 hover:border-apple-blue hover:text-apple-blue transition-colors text-left';
        btn.innerText = text;
        btn.onclick = () => handleSend(text);
        div.appendChild(btn);
    });
    chatContainer.appendChild(div);
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

// 新增：渲染建议气泡的函数
function renderSuggestions(suggestions) {
    const div = document.createElement('div');
    div.className = 'suggestion-chips flex flex-wrap gap-2 mt-2 ml-10 mb-4 animate-fade-in'; // ml-10 是为了对齐头像
    
    suggestions.forEach(text => {
        const btn = document.createElement('button');
        btn.className = 'text-xs bg-white border border-gray-200 text-gray-600 px-3 py-1.5 rounded-full hover:bg-gray-50 hover:border-apple-blue hover:text-apple-blue transition-colors text-left';
        btn.innerText = text;
        btn.onclick = () => handleSend(text); // 点击直接发送
        div.appendChild(btn);
    });
    
    chatContainer.appendChild(div);
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

// --- 5. 辅助函数 (保持不变) ---
function updateBotMessage(element, text) {
    if (typeof marked !== 'undefined') {
        element.innerHTML = marked.parse(text);
    } else {
        element.innerText = text;
    }
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

function renderMarkdown(element, text) {
    if (typeof marked !== 'undefined') element.innerHTML = marked.parse(text);
    else element.innerText = text;
}

function appendMessage(html, type) {
    if (!chatContainer) return;
    const div = document.createElement('div');
    div.className = `flex gap-3 ${type === 'user' ? 'flex-row-reverse' : ''}`;
    const avatar = type === 'bot' 
        ? `<div class="w-8 h-8 rounded-full bg-black flex items-center justify-center text-white text-xs flex-shrink-0"><i class="fa-solid fa-robot"></i></div>`
        : `<div class="w-8 h-8 rounded-full bg-[#0071e3] flex items-center justify-center text-white text-xs flex-shrink-0"><i class="fa-solid fa-user"></i></div>`;
    const bubbleStyle = type === 'bot' ? 'bg-[#f5f5f7] text-[#1d1d1f]' : 'bg-[#0071e3] text-white';
    const msgId = `msg-${Date.now()}-${Math.random()}`;
    div.innerHTML = `${avatar}<div id="${msgId}" class="${bubbleStyle} p-3 rounded-2xl ${type === 'bot' ? 'rounded-tl-none' : 'rounded-tr-none'} text-sm max-w-[85%] leading-relaxed prose prose-sm overflow-hidden break-words">${html}</div>`;
    chatContainer.appendChild(div);
    chatContainer.scrollTop = chatContainer.scrollHeight;
    return msgId;
}

function saveToHistory(role, content) {
    let history = JSON.parse(localStorage.getItem('coze_chat_history') || "[]");
    history.push({ role: role, content: content });
    localStorage.setItem('coze_chat_history', JSON.stringify(history));
}

function loadChatHistory() {
    if (!chatContainer) return;
    let history = JSON.parse(localStorage.getItem('coze_chat_history') || "[]");
    history.forEach(item => {
        const msgId = appendMessage(item.content, item.role);
        if (item.role === 'bot') renderMarkdown(document.getElementById(msgId), item.content);
    });
}

// 🔥 新增：添加一个清空上下文的按钮功能（可选，但在调试时很有用）
function clearHistory() {
    // 弹窗提示更加明确
    if(confirm('确定要开启新对话吗？\n\n这将清除当前的聊天记录和智能体的短期记忆。')) {
        // 1. 清除界面上的聊天记录
        localStorage.removeItem('coze_chat_history');
        
        // 2. 清除会话ID (让 Coze 开启新会话)
        localStorage.removeItem('app_conversation_id'); 
        
        // 3. 刷新页面
        location.reload();
    }
}

// 通用弹窗保持不变
function openModal(title, htmlContent) {
    const modal = document.getElementById('universal-modal');
    if (modal) {
        const content = document.getElementById('modal-content');
        if (content) {
            document.getElementById('m-title').innerText = title;
            document.getElementById('m-body').innerHTML = htmlContent;
            modal.classList.remove('hidden');
            setTimeout(() => {
                content.classList.remove('scale-95', 'opacity-0');
                content.classList.add('scale-100', 'opacity-100');
            }, 10);
        } else {
            alert(title + "\n\n" + htmlContent.replace(/<[^>]+>/g, ''));
        }
    }
}
function closeModal() {
    const modal = document.getElementById('universal-modal');
    const content = document.getElementById('modal-content');
    if (modal && content) {
        content.classList.remove('scale-100', 'opacity-100');
        content.classList.add('scale-95', 'opacity-0');
        setTimeout(() => modal.classList.add('hidden'), 300);
    }
}