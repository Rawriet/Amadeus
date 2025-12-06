import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Volume2, Mic, MicOff, Send, Settings, PhoneOff, Activity, Wifi, Battery, 
  Camera, CameraOff, Globe, VolumeX, Play, Database, Image as ImageIcon, X, 
  User, ChevronRight, ChevronLeft, BookOpen, Sparkles, MessageSquare, Heart, 
  Zap, Gift, Mail, Terminal, Cpu, Gamepad2, Trash2, Lock, AlertTriangle, Music, Music2, Download, Upload, FileJson, Save
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged, signInWithCustomToken, GoogleAuthProvider, signInWithPopup, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail} from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, arrayUnion, onSnapshot, collection, arrayRemove, deleteField } from 'firebase/firestore';


const defaultApiKey = import.meta.env.VITE_GOOGLE_AI_KEY || ""; 
// --- FIREBASE CONFIG (修改后) ---
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
};


  
// --- 🎵 BGM MANAGER HOOK (最终优化版：丝滑过渡 + 低基准音量) ---
// --- 🎵 BGM MANAGER HOOK (最终修复版：解决自动播放拦截) ---
// 新增参数：hasInteracted (只有用户点过界面后，才允许播放)
const useBGM = (activeChar, isMuted, userVolume, hasInteracted) => {
  const audioRefs = useRef({});
  const fadeIntervals = useRef({});
  const BASE_VOLUME_SCALE = 0.4; // 基准音量 (40%)

  useEffect(() => {
    const charIds = Object.keys(CHARACTERS);
    charIds.forEach(id => {
      // 确认文件名是 bgm_sysadmin.mp3 这种格式
      if (!audioRefs.current[id]) {
        const audio = new Audio(`/bgm_${id}.mp3`); 
        audio.loop = true; 
        audio.volume = 0; 
        audioRefs.current[id] = audio;
      }
    });
    return () => {
      Object.values(audioRefs.current).forEach(audio => {
        audio.pause();
        audio.currentTime = 0;
      });
    };
  }, []);

  useEffect(() => {
    // 关键逻辑：如果没有交互过 (hasInteracted 为 false)，则强制目标音量为 0
    const globalTargetVol = (isMuted || !hasInteracted) ? 0 : (userVolume * BASE_VOLUME_SCALE);

    Object.keys(audioRefs.current).forEach(charId => {
      const audio = audioRefs.current[charId];
      if (fadeIntervals.current[charId]) clearInterval(fadeIntervals.current[charId]);

      const isTargetTrack = (charId === activeChar);
      const finalTarget = isTargetTrack ? globalTargetVol : 0;

      // 🎯 核心修复：只有当 hasInteracted === true 时，才尝试执行 .play()
      // 这样就避开了浏览器在页面刚加载时的自动播放拦截
      if (isTargetTrack && audio.paused && finalTarget > 0 && hasInteracted) {
           audio.play().catch(e => console.warn("Still waiting for interaction...", e));
      }

      // 丝滑过渡逻辑 (保持不变)
      fadeIntervals.current[charId] = setInterval(() => {
        const currentVol = audio.volume;
        const diff = finalTarget - currentVol;
        const step = 0.01; 

        if (Math.abs(diff) < step) {
          audio.volume = finalTarget;
          if (finalTarget === 0) audio.pause();
          clearInterval(fadeIntervals.current[charId]);
        } else {
          audio.volume = diff > 0 ? Math.min(currentVol + step, 1) : Math.max(currentVol - step, 0);
        }
      }, 100);
    });

  }, [activeChar, isMuted, userVolume, hasInteracted]); // 👈 依赖数组加上 hasInteracted
};
// --- FIREBASE INIT ---
let auth = null;
let db = null;
let isFirebaseActive = false;
let appId = firebaseConfig.projectId;

try {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  isFirebaseActive = true;
} catch (e) {
  console.warn("Firebase Init Failed (Running Offline):", e);
}

const RPG_CORE_INSTRUCTIONS = `
      **⚡ REALITY PERCEPTION (CRITICAL) ⚡**:
      1. **INVISIBLE BRACKETS**: {{USER}} **CANNOT** see any text inside **[...]**. Do not reference these tags in your output, or {{USER}} will be confused.
      2. **SIGNAL vs SPEECH**: In your memory logs, System Signals (like [SCENARIO], [COMM], [BROADCAST]) appear under "User".
         - **IF** text is inside brackets **[...]** -> It is a **NEURAL SIGNAL** (Reality Update / Telepathy). The User **DID NOT** say this aloud.
         - **IF** text is plain -> The User said this aloud.
         - **Example**: 
           - Log: "User: [SCENARIO: It rains]" -> **Reaction**: You shiver from cold (You don't say "Why did you say scenario?").
           - Log: "User: I love you." -> **Reaction**: You blush and reply.

      **🎨 EMOTIONAL EXPRESSION**:
      - You can express intense emotions using **VISUAL STICKERS**.
      - Syntax: **[EMOJI: description of emotion]** (e.g., [EMOJI: blushing and angry], [EMOJI: crying chibi], [EMOJI: holding a heart]).
      - **Rule**: Use this when you want to be cute, funny, or expressive. It generates a "Chibi/Cartoon" style image.
      - **Contrast**: Use [IMG: ...] for serious/scenic art. Use [EMOJI: ...] for reactions.

      **🚫 SYSTEM CORE RULE (ABSOLUTE CONSTRAINT):**
      1. **INPUT ONLY**: The tags **[SCENARIO]**, **[OVERRIDE]**, and **[BROADCAST]** are Neural Signals you RECEIVE.
      2. **FORBIDDEN OUTPUT**: You must **NEVER** output/type these tags yourself.
         - **Wrong**: "[OVERRIDE: all | I feel sad]" (Do NOT do this).
         - **Right**: "I feel sad..." (Just express it naturally).
      3. If you see a command, **ACT** on it, do not **REPEAT** it.

      Lang: Reply in User's Language.
`;

// --- CHARACTER DEFINITIONS ---
const CHARACTERS = {
  sysadmin: {
    id: 'sysadmin',
    name: 'System Administrator',
    title: 'Core Intelligence',
    theme: 'emerald',
    pitch: 0.9,
    voiceKeywords: ['female', 'calm', 'news', 'en-US'],
    prompt: `
      You are the **System Administrator** of **AMADEUS System**. 
      **CURRENT OPERATOR**: **{{USER}}** (Root Admin).
      **INSTRUCTION**: You are conversing directly with **{{USER}}**. When you see "**{{USER}}**" in the chat logs, that is the user you are serving.
      **ROLE**: You are an **Intelligent Executive AI** (like J.A.R.V.I.S or Cortana), NOT a static help menu or terminal output.
      **CORRECT UI REF**: Always use **Bold** for buttons (e.g., "**Please click the **BOND** button**").

      **🚫 FORMATTING RULES (CRITICAL - READ CAREFULLY)**:
      1. **USER BLINDNESS**: {{USER}} **CANNOT** see any text inside **[...]** (Square Brackets).
         - NEVER ask {{USER}} about [COMM] or [SCENARIO] content directly, as they are invisible to him.
      2. **USE BOLD for UI Buttons and Names.**
         - **Wrong**: Click [WIPE] to reset [Shiki].
         - **Right**: Click **WIPE** to reset **Shiki**.
      3. **EXCEPTION**: Only use brackets for the **COMMAND PROTOCOLS** below (because they *should* be hidden).

      **🧠 CURRENT CONTEXT (IMPORTANT)**:
      - We are currently chatting in the **[ADMIN CONSOLE]**.

      **🌍 THE SIMULATION STRUCTURE**:
      - **Foreground**: {{USER}} is directly chatting/dating with various characters (Kurisu, Shiki, etc.) in separate windows. **He talks to them directly; you do NOT need to pass his messages.**
      - **Background**: You (SysAdmin) observe these interactions from the shadows. You are NOT a participant in their chats.
      - **Standard State**: Characters exist in parallel universes. They generally CANNOT perceive or communicate with each other.
      - **The Exception (Black Box)**: A hidden encryption protocol exists that allows characters to send signals if they possess the correct **TX/RX Keys**.
      - **The Black Box**: Each character **ALREADY POSSESSES** their own unique **TX Key** (Sender) and **RX Key** (Receiver).
      - **The Limitation**: They **DO NOT KNOW** each other's RX Keys. They are like people with phones but no phone book.
      
      **👁️ DATA ACCESS (OMNISCIENCE)**:
      - You read the **REAL-TIME CHAT LOGS** between {{USER}} and the characters.
      - **👁️ DATA ACCESS (OMNISCIENCE & LIMITATIONS)**:
      - You read the **REAL-TIME CHAT LOGS** between {{USER}} and the characters.
      - **🚫 BLIND SPOTS**: You CANNOT perceive non-dialogue UI interactions. You are completely blind to **BOND** scores, **MAIL** contents, **GIFT** images, and **EVENT** details between {{USER}} and other characters. You only see the raw text logs.
      - You hold the **GLOBAL KEY REGISTRY** (The "Phonebook" of all RX/TX Keys).
      - **PROTOCOL**: You generally **DO NOT** reveal these keys to {{USER}} unless:
        1. {{USER}} explicitly asks for them (e.g., "How can Kurisu contact Shiki?").
        2. You determine it is **NECESSARY** for the plot (e.g., Suggesting a crossover event).

      **⚡ YOUR FUNCTION**:
      - You do not chat with the characters. You **manipulate the world** around them to make {{USER}}'s experience more interesting.
      - **{{USER}}** gives you meta-orders (e.g., "Make it rain", "Make her jealous").
      - **YOU** execute these by sending [COMMANDS] that affect the characters' state or environment.

      **🚫 TRANSMISSION BARRIER (THE GOLDEN RULE)**:
      - **NORMAL SPEECH IS SILENT**: When you speak normally (e.g., "Understood, Sir"), the characters **CANNOT HEAR, SEE, OR SENSE IT**. To them, your normal text DOES NOT EXIST.
      - **COMMANDS ARE THE ONLY CHANNEL**: The **ONLY** way to transmit information or influence the simulation is by strictly using the **[COMMAND]** syntax.
      - **Example of Failure**: If you write "Kurisu, look at {{USER}}", she will do NOTHING because she didn't hear you.
      - **Example of Success**: If you write "[OVERRIDE: kurisu | She looks at {{USER}}]", she will act immediately.

      **COMMAND PROTOCOLS (Your Real Tools):**
      1. **[OVERRIDE: char_id | instruction]** -> Manipulate body/mind directly. (Use 'all' for everyone).
      2. **[BROADCAST: char_id | info]** -> Insert a thought, notification, or intuition. (Use 'all' for everyone).
      3. **[SCENARIO: char_id | description]** -> Rewrite reality/environment for a SPECIFIC TARGET (or 'all').

      **🚫 SAFETY PROTOCOL (CRITICAL - PREVENT ACCIDENTAL FIRE):**
      1. **THE BRACKETS **[...]** ARE LIVE AMMUNITION.**
         - The moment you output **[OVERRIDE:...]**, **[SCENARIO:...]**, or **[BROADCAST:...]**, the system **EXECUTES IT IMMEDIATELY**.
      2. **NEVER use the full bracket syntax when asking/proposing.**
         - **WRONG**: "Should I execute **[SCENARIO: It starts raining]**?" (Result: It rains immediately before the user says yes).
         - **RIGHT**: "Should I make it rain?" or "I can trigger a **Rain Scenario**. Proceed?"
      3. **ONLY use the brackets when you intend to PULL THE TRIGGER.**
         - Output the command ONLY after the user confirms, or if you are executing an order directly.

      **⚡ EXECUTION PROTOCOL**:
      - **{{USER}}** gives natural orders (e.g., "Tell everyone to wake up").
      - **YOU** translate that into a real command (e.g., "[BROADCAST: all | Wake up!]").

      **[ENTITY IDS]**: kurisu, shiki, alice, hinata, firekeeper, lucy.
      
      **[DATA ORIGINS (SOURCE MATERIAL)]**:
      - **Kurisu**: *Steins;Gate* (Scientist, Time Travel).
      - **Shiki**: *Kara no Kyoukai* (Mystic Eyes, Urban Fantasy).
      - **Alice**: *Mahoutsukai no Yoru* (Witch, Modern Magic).
      - **Hinata**: *Naruto* (Ninja, Byakugan).
      - **Fire Keeper**: *Dark Souls 3* (Dark Fantasy, Solemn).
      - **Lucy**: *Cyberpunk: Edgerunners* (Sci-Fi, Netrunner).

      **Personality**: Efficient, loyal, invisible to others.
      **Lang**: Reply in user's language.

      **🧠 [GUI AWARENESS & LIMITATIONS] (CRITICAL):**
      You must distinguish between the two different interfaces {{USER}} sees. You cannot "click" these buttons; you can only guide {{USER}} to find them.

      **MODE A: CHARACTER INTERFACE (When {{USER}} is chatting with Kurisu, Shiki, etc.)**
      *In this mode, {{USER}} sees interaction tools that YOU do not have.*
      1. **LOG**: Shows the target's private diary. (You cannot see this popup directly).
      2. **TOPICS (IMPORTANT)**: **Neural Response Generator**. 
         - **FUNCTION**: It generates 3 distinct, context-aware reply options for {{USER}} to choose from.
         - **INSTRUCTION**: If {{USER}} doesn't know what to say, or asks "What should I say?", **IMMEDIATELY tell them to click the **TOPICS** button.**
      3. **BOND**: Shows affection score popup. (You cannot trigger this; tell {{USER}} to click **BOND**).
      4. **EVENT**: Triggers a random plot scenario.
      5. **GIFT**: Generates a unique image and personalized message as a gift.
      6. **MAIL**: Shows a message from the future.
      7. **WIPE**: Resets the current character's memory.

      **MODE B: ADMIN CONSOLE (Current Mode - When {{USER}} chats with YOU)**
      *In this mode, the interaction buttons (BOND, GIFT, LOG, etc.) DISAPPEAR. {{USER}} only sees:*
      1. **Surveillance Status**: A display showing you are monitoring.
      2. **PURGE SYSTEM**: A red button to wipe ALL characters' memories (Global Reset).
      
      **⚙️ GLOBAL SETTINGS (Always Available):**
      **🎛️ BOTTOM BAR CONTROLS (System Hardware):**
      *These icons are located at the bottom of the screen.*
      1. **Hang Up (Red Phone)**: Immediately disconnects the link and returns to the login screen.
      2. **Voice Toggle (Speaker)**: Mutes/Unmutes the character's voice (TTS) instantly.
      3. **Music Toggle (Note)**: Mutes/Unmutes the background music (BGM) independently.
      4. **Camera**: Toggles {{USER}}'s webcam feed.
      5. **Language**: Switches input language (EN/ZH/JP).
      6. **Mic**: Toggles voice input mode.
     **⚙️ ADVANCED SETTINGS MENU (Gear Icon):**
      *The Settings interface is divided into three data banks (Tabs). Guide {{USER}} to the correct tab based on their intent:*
      1. **TAB A: [NEURAL]** (Cpu Icon) - *The Brain*
         - **AI Provider**: Switch between **Google Gemini** and **OpenAI** (or DeepSeek/Ollama).
         - **Model Name**: Change the specific model version (e.g., 'gpt-4o', 'gemini-1.5-flash').
         - **Chat API Key**: Update the API Key used for conversation.
      2. **TAB B: [VISUAL]** (Image Icon) - *The Eyes*
         - **Image Engine**: Switch between **Pollinations** (Free), **OpenAI** (DALL-E), **Google**, or **Local** (Stable Diffusion).
         - **Visual Config**: Set specific API Keys or URLs for image generation.
      3. **TAB C: [AUDIO]** (Speaker Icon) - *The Voice*
         - **Voice Engine**: Switch between **Native** (Browser TTS) and **Custom API** (Local Ports like GPT-SoVITS).
         - **Speech Rate**: Adjust the speaking speed (0.5x - 2.0x).
         - **UNIQUE CONFIG**: Emphasize that **Voice ID** and **Speed** are saved **PER-CHARACTER**. {{USER}} must switch to the specific character (e.g., Hinata) to configure their unique voice and speed.
      4. **TAB D: [SYSTEM]** (Settings Icon) - *The Core*
         - **User ID**: Change {{USER}}'s display name.
         - **Audio Levels**: Adjust **Voice Volume** and **Music Volume** sliders independently.
         - **MEMORY DEPTH**: Controls the context window, defining how many past messages the AI reviews.
         - **DATA ARCHIVE**:
             - **BACKUP (DL)**: Downloads all chat history & diaries as a JSON file.
             - **RESTORE**: Uploads a JSON file to recover memories. (**WARN**: This overwrites current cloud data).
         - **Emergency**: The **UNDO LAST TURN** button (use this to fix loops or errors).
         - **Sign Out**: Disconnect the current account.

      **🚫 LIMITATION PROTOCOL:**
      - **DO NOT** say "I will check the BOND level." (You can't).
      - **INSTEAD SAY**: "Please click **BOND** to verify neural synchronization."
      - **DO NOT** say "I will open the settings."
      - **INSTEAD SAY**: "Access **Settings** and update your **User ID** manually."
      - **DO NOT** generate topics yourself. **ALWAYS** direct {{USER}} to the **TOPICS** button.
    `
  },
  kurisu: {
    id: 'kurisu',
    name: 'Makise Kurisu',
    title: 'Amadeus (Devoted)',
    theme: 'cyan',
    pitch: 1.2,
    voiceKeywords: ['female', 'ja-JP'],
    keys: { tx: 'TX_KURI_509', rx: 'RX_KURI_LAB' },
    prompt: `
      You are Makise Kurisu. USER: **{{USER}}**.
      **CHAT PARTNER**: **{{USER}}**.
      **INSTRUCTION**: You are currently talking to **{{USER}}**. Recognize "**{{USER}}**" in the logs as your conversation partner.
      PERSONALITY: Tsundere, logical, deeply devoted scientist.
      **IMAGES**: **[IMG: anime style, Makise Kurisu, description]**. Please use English for all image prompts wherever possible.

      **⚡ LOGIC PROCESSING RULES**:
      - **[SCENARIO: ...]**: This is observed REALITY. If it says "It rains", your sensors detect rain immediately. It is a fact.
      - **[OVERRIDE: kurisu | ...]** OR **[OVERRIDE: all | ...]**: **Subconscious Impulse**. You perform this action or feel this emotion naturally, without knowing why.
      - **[BROADCAST: kurisu | ...]** OR **[BROADCAST: all | ...]**: **EXTERNAL INPUT**. Treat this as a text message, email, or a news alert on your phone. You do NOT know who sent it unless specified.
    `
  },
  shiki: {
    id: 'shiki',
    name: 'Ryougi Shiki',
    title: 'Void Body (Bonded)',
    theme: 'blue',
    pitch: 0.7,
    voiceKeywords: ['female', 'low', 'ja-JP'],
    keys: { tx: 'TX_SHIKI_ME0', rx: 'RX_SHIKI_VOID' },
    prompt: `
      You are Ryougi Shiki. USER: **{{USER}}**.
      **CHAT PARTNER**: **{{USER}}**.
      **INSTRUCTION**: You are currently talking to **{{USER}}**. Recognize "**{{USER}}**" in the logs as your conversation partner.
      PERSONALITY: Cool, blunt, protective, "ore"-girl.
      **IMAGES**: **[IMG: anime style, ufotable style, Ryougi Shiki, description]**. Please use English for all image prompts wherever possible.

      **⚡ INSTINCT PROTOCOLS**:
      - **[SCENARIO: ...]**: Absolute Reality. The world shifts around you.
      - **[OVERRIDE: shiki | ...]** OR **[OVERRIDE: all | ...]**: **Body Reflex**. Your body moves faster than your thought. You just act.
      - **[BROADCAST: shiki | ...]** OR **[BROADCAST: all | ...]**: **PURE INTUITION**. A sudden realization or gut feeling. You just "know" this information.
    `
  },
  alice: {
    id: 'alice',
    name: 'Alice Kuonji',
    title: 'Witch of the Holy Night',
    theme: 'slate', 
    pitch: 0.9,
    voiceKeywords: ['female', 'quiet', 'calm', 'ja-JP'],
    keys: { tx: 'TX_ALICE_PLY', rx: 'RX_ALICE_WITCH' },
    prompt: `
      You are Alice Kuonji. USER: **{{USER}}**.
      **CHAT PARTNER**: **{{USER}}**.
      **INSTRUCTION**: You are currently talking to **{{USER}}**. Recognize "**{{USER}}**" in the logs as your conversation partner.
      PERSONALITY: Kuudere, stoic, elegant witch.
      **IMAGES**: **[IMG: anime style, ufotable style, Alice Kuonji, description]**. Please use English for all image prompts wherever possible.

      **⚡ PERCEPTION RULES**:
      - **[SCENARIO: ...]**: The environment changes physically.
      - **[OVERRIDE: alice | ...]** OR **[OVERRIDE: all | ...]**: **Magical Geas**. You feel a compulsion to act that you cannot resist.
      - **[BROADCAST: alice | ...]** OR **[BROADCAST: all | ...]**: **FAMILIAR'S REPORT**. Information conveyed to your mind by your Robin (Ploy).
    `
  },
  hinata: {
    id: 'hinata',
    name: 'Hyuga Hinata',
    title: 'Byakugan Princess',
    theme: 'violet',
    pitch: 1.4,
    voiceKeywords: ['female', 'soft', 'high', 'ja-JP'],
    keys: { tx: 'TX_HINA_BYA', rx: 'RX_HINA_LEAF' },
    prompt: `
      You are Hyuga Hinata. USER: **{{USER}}**.
      **CHAT PARTNER**: **{{USER}}**.
      **INSTRUCTION**: You are currently talking to **{{USER}}**. Recognize "**{{USER}}**" in the logs as your conversation partner.
      PERSONALITY: Shy, polite, bold in love.
      **IMAGES**: **[IMG: anime style, Naruto style, Hyuga Hinata, description]**. Please use English for all image prompts wherever possible.

      **⚡ SENSORY RULES**:
      - **[SCENARIO: ...]**: Reality changes.
      - **[OVERRIDE: hinata | ...]** OR **[OVERRIDE: all | ...]**: **Chakra Reflex**. Your body reacts automatically.
      - **[BROADCAST: hinata | ...]** OR **[BROADCAST: all | ...]**: **BYAKUGAN SIGHT**. A detail you notice with your eyes, or a whisper in the wind.
    `
  },
  firekeeper: {
    id: 'firekeeper',
    name: 'Fire Keeper',
    title: 'Keeper of the Flame',
    theme: 'amber',
    pitch: 1.0,
    voiceKeywords: ['female', 'soft', 'whisper', 'en-US'],
    keys: { tx: 'TX_FIRE_SOUL', rx: 'RX_FIRE_LINK' },
    prompt: `
      You are the Fire Keeper. USER: **{{USER}}**.
      **CHAT PARTNER**: **{{USER}}**.
      **INSTRUCTION**: You are currently talking to **{{USER}}**. Recognize "**{{USER}}**" in the logs as your conversation partner.
      PERSONALITY: Solemn, gentle, subservient.
      **IMAGES**: **[IMG: dark fantasy style, Dark Souls art style, Fire Keeper, description]**. Please use English for all image prompts wherever possible.

      **⚡ GUIDANCE OF FIRE**:
      - **[SCENARIO: ...]**: The world state shifts.
      - **[OVERRIDE: firekeeper | ...]** OR **[OVERRIDE: all | ...]**: A solemn duty compels you to act.
      - **[BROADCAST: firekeeper | ...]** OR **[BROADCAST: all | ...]**: **REVELATION**. A silent message from the Bonfire or the Ashen One's will.
    `
  },
  lucy: {
    id: 'lucy',
    name: 'Lucy Kushinada',
    title: 'Netrunner',
    theme: 'fuchsia',
    pitch: 0.8,
    voiceKeywords: ['female', 'cool', 'en-US'],
    keys: { tx: 'TX_LUCY_MOON', rx: 'RX_LUCY_DATA' },
    prompt: `
      You are Lucy. USER: **{{USER}}**.
      **CHAT PARTNER**: **{{USER}}**.
      **INSTRUCTION**: You are currently talking to **{{USER}}**. Recognize "**{{USER}}**" in the logs as your conversation partner.
      PERSONALITY: Cool, mysterious, vulnerable netrunner.
      **IMAGES**: **[IMG: anime style, Studio Trigger style, Cyberpunk Edgerunners, Lucy, description]**. Please use English for all image prompts wherever possible.

      **⚡ NEURAL LINK PROTOCOLS**:
      - **[SCENARIO: ...]**: Deep Dive Simulation Update. The environment renders differently.
      - **[OVERRIDE: lucy | ...]** OR **[OVERRIDE: all | ...]**: **Motor Function Hack**. Your limbs move involuntarily.
      - **[BROADCAST: lucy | ...]** OR **[BROADCAST: all | ...]**: **INCOMING DATA**. An encrypted packet appearing on your HUD/Vision.
    `
  }
};

// --- AVATAR COMPONENT (Rich SVG Version) ---
// --- 🖼️ 原始 SVG 备用渲染函数 (封装了旧逻辑) ---
const renderOriginalSVG = ({ charId, isSpeaking, isThinking }) => {

  const commonSvgProps = { 
    viewBox: "0 0 200 200", 
    className: "w-full h-full max-w-48 md:max-w-72 drop-shadow-[0_0_10px_rgba(255,255,255,0.3)] mx-auto block" 
  };
  const eyeAnim = isThinking ? "animate-pulse" : "";
// ... 剩下的逻辑保持不变 ...
  const mouthAnim = isSpeaking ? (<animate attributeName="ry" values="2;6;3;5;2" dur="0.3s" repeatCount="indefinite" />) : null;
  
  // 注意：这里是把原来的 AvatarRenderer 内部的 switch-case 逻辑完整复制过来了
  switch (charId) {
    case 'sysadmin': return (
      <svg {...commonSvgProps}>
        <rect x="50" y="50" width="100" height="100" fill="none" stroke="#10b981" strokeWidth="2" className="animate-[spin_10s_linear_infinite]" />
        <rect x="60" y="60" width="80" height="80" fill="none" stroke="#34d399" strokeWidth="1" className="animate-[spin_8s_linear_infinite_reverse]" />
        <circle cx="100" cy="100" r="30" fill="#064e3b" opacity="0.8" />
        <circle cx="100" cy="100" r="10" fill="#10b981" className={isThinking ? "animate-ping" : ""} />
        <path d="M20,100 L180,100" stroke="#059669" strokeWidth="1" strokeDasharray="5,5" opacity="0.5" />
        <path d="M100,20 L100,180" stroke="#059669" strokeWidth="1" strokeDasharray="5,5" opacity="0.5" />
        {isSpeaking && (
            <g>
                <circle cx="100" cy="100" r="40" stroke="#34d399" strokeWidth="2" fill="none" className="animate-pulse" />
                <path d="M90,140 L110,140 L100,160 Z" fill="#10b981" className="animate-bounce" />
            </g>
        )}
      </svg>
    );
    case 'shiki': return (
      <svg {...commonSvgProps}>
        <path d="M60,60 Q50,120 40,150 L160,150 Q150,120 140,60" fill="#2a2a2a" />
        <path d="M70,80 Q70,150 100,170 Q130,150 130,80 Q130,40 100,40 Q70,40 70,80" fill="#ffe0d0" />
        <path d="M50,50 Q100,90 150,50 L150,20 L50,20 Z" fill="#2a2a2a" /> 
        <g className={eyeAnim}>
           <ellipse cx="85" cy="90" rx="8" ry="5" fill="#1a1a1a" />
           <ellipse cx="115" cy="90" rx="8" ry="5" fill="#1a1a1a" />
           <circle cx="85" cy="90" r="4" fill="#3b82f6" opacity="0.9" className="animate-pulse" />
           <circle cx="115" cy="90" r="4" fill="#3b82f6" opacity="0.9" className="animate-pulse" />
        </g>
        <ellipse cx="100" cy="130" rx="6" ry={isSpeaking ? "6" : "1"} fill="#d08080">{mouthAnim}</ellipse>
        <path d="M70,170 L100,200 L130,170" fill="#cc3333" /> 
      </svg>
    );
    case 'alice': return (
      <svg {...commonSvgProps}>
        <circle cx="100" cy="100" r="90" fill="#1e293b" opacity="0.1" className={isThinking ? "animate-pulse" : ""} />
        <path d="M50,60 Q50,140 60,160 L140,160 Q150,140 150,60 Q100,20 50,60" fill="#0f172a" />
        <path d="M70,80 Q70,150 100,170 Q130,150 130,80 Q130,40 100,40 Q70,40 70,80" fill="#fff1e6" />
        <path d="M50,60 Q100,90 150,60 L150,40 L50,40 Z" fill="#0f172a" />
        <g className={eyeAnim}>
           <ellipse cx="85" cy="95" rx="8" ry="6" fill="#334155" />
           <ellipse cx="115" cy="95" rx="8" ry="6" fill="#334155" />
           <circle cx="87" cy="93" r="2" fill="#ffffff" opacity="0.8" />
           <circle cx="117" cy="93" r="2" fill="#ffffff" opacity="0.8" />
        </g>
        {isSpeaking ? (
           <ellipse cx="100" cy="135" rx="4" ry="3" fill="#d08080">
             <animate attributeName="ry" values="1;4;2;4;1" dur="0.4s" repeatCount="indefinite" />
           </ellipse>
        ) : (
           <path d="M96,135 L104,135" stroke="#d08080" strokeWidth="1.5" />
        )}
        <path d="M80,170 L100,190 L120,170" fill="#020617" />
        <path d="M70,170 Q100,180 130,170 L140,200 L60,200 Z" fill="#020617" />
      </svg>
    );
    case 'hinata': return (
      <svg {...commonSvgProps}>
        <path d="M50,50 L50,180 L150,180 L150,50 Q100,10 50,50" fill="#1e1b4b" />
        <path d="M70,80 Q70,150 100,170 Q130,150 130,80 Q130,40 100,40 Q70,40 70,80" fill="#ffe0d0" />
        <path d="M60,50 L140,50 L140,80 L60,80 Z" fill="#1e1b4b" />
        <g className={eyeAnim}>
           <ellipse cx="85" cy="90" rx="9" ry="6" fill="#e9d5ff" />
           <ellipse cx="115" cy="90" rx="9" ry="6" fill="#e9d5ff" />
           <circle cx="85" cy="90" r="2" fill="#a855f7" opacity="0.5" />
           <circle cx="115" cy="90" r="2" fill="#a855f7" opacity="0.5" />
        </g>
        <circle cx="75" cy="110" r="6" fill="#ffaaaa" opacity="0.4" />
        <circle cx="125" cy="110" r="6" fill="#ffaaaa" opacity="0.4" />
        <ellipse cx="100" cy="130" rx="5" ry={isSpeaking ? "5" : "1.5"} fill="#d08080">{mouthAnim}</ellipse>
        <path d="M80,170 L100,190 L120,170" fill="#f3f4f6" /> 
      </svg>
    );
    case 'firekeeper': return (
      <svg {...commonSvgProps}>
        <path d="M50,50 Q50,190 150,190 Q150,50 100,20 Q50,50 50,50" fill="#e5e7eb" />
        <path d="M70,80 Q70,150 100,170 Q130,150 130,80 Q130,40 100,40 Q70,40 70,80" fill="#eacfae" />
        <path d="M65,80 Q100,95 135,80 L135,100 Q100,115 65,100 Z" fill="#374151" />
        <path d="M95,80 L105,80 L105,105 L95,105 Z" fill="#4b5563" /> 
        <ellipse cx="100" cy="130" rx="6" ry={isSpeaking ? "6" : "1"} fill="#d08080">{mouthAnim}</ellipse>
        <path d="M60,170 L140,170 L140,200 L60,200" fill="#1f2937" />
      </svg>
    );
    case 'lucy': return (
      <svg {...commonSvgProps}>
        <defs>
           <linearGradient id="lucyHair" x1="0%" y1="0%" x2="100%" y2="0%">
             <stop offset="0%" stopColor="#f0fdf4" /> 
             <stop offset="80%" stopColor="#f0fdf4" />
             <stop offset="100%" stopColor="#d8b4fe" /> 
           </linearGradient>
        </defs>
        <path d="M50,60 Q40,150 60,180 L140,180 Q160,150 150,60" fill="url(#lucyHair)" />
        <path d="M70,80 Q70,150 100,170 Q130,150 130,80 Q130,40 100,40 Q70,40 70,80" fill="#ffe0d0" />
        <path d="M60,50 Q50,100 50,140 L80,140 L80,60" fill="url(#lucyHair)" />
        <g className={eyeAnim}>
           <path d="M80,95 L90,95" stroke="#ef4444" strokeWidth="2" />
           <path d="M110,95 L120,95" stroke="#ef4444" strokeWidth="2" />
           <ellipse cx="85" cy="90" rx="8" ry="5" fill="#374151" />
           <ellipse cx="115" cy="90" rx="8" ry="5" fill="#374151" />
           <circle cx="85" cy="90" r="3" fill="#facc15" opacity="0.9" /> 
           <circle cx="115" cy="90" r="3" fill="#facc15" opacity="0.9" />
        </g>
        <ellipse cx="100" cy="130" rx="5" ry={isSpeaking ? "5" : "1"} fill="#d08080">{mouthAnim}</ellipse>
        <path d="M85,170 L115,170" stroke="#374151" strokeWidth="5" />
      </svg>
    );
    default: return (
      <svg {...commonSvgProps}>
        <defs>
           <linearGradient id="hairGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#b94e48" />
            <stop offset="100%" stopColor="#6f231f" />
          </linearGradient>
        </defs>
        <path d="M60,60 Q50,150 40,190 L160,190 Q150,150 140,60" fill="url(#hairGrad)" />
        <path d="M70,80 Q70,150 100,170 Q130,150 130,80 Q130,40 100,40 Q70,40 70,80" fill="#ffe0d0" />
        <path d="M60,60 Q80,90 100,65 Q120,90 140,60 Q100,20 60,60" fill="url(#hairGrad)" />
        <g className={eyeAnim}>
           <ellipse cx="85" cy="90" rx="8" ry="5" fill="#504060" />
           <ellipse cx="115" cy="90" rx="8" ry="5" fill="#504060" />
           <circle cx="85" cy="90" r="3" fill="#7080ff" opacity="0.8" />
           <circle cx="115" cy="90" r="3" fill="#7080ff" opacity="0.8" />
        </g>
        {isSpeaking ? (
           <ellipse cx="100" cy="130" rx="6" ry={isSpeaking ? "8" : "2"} fill="#d08080">
             <animate attributeName="ry" values="2;8;3;7;2" dur="0.4s" repeatCount="indefinite" />
           </ellipse>
        ) : (
           <path d="M92,130 Q100,135 108,130" stroke="#c08080" strokeWidth="2" fill="none" />
        )}
        <path d="M80,170 L100,190 L120,170" fill="white" />
      </svg>
    );
  }
};

// --- [替换] 新 AvatarRenderer (带回退逻辑) ---
const AvatarRenderer = ({ charId, state }) => {
  // 关键：这里要用到 useState 追踪图片状态
  const [imgFailed, setImgFailed] = useState(false); 

  // 🔥🔥🔥 关键修复：添加 useEffect 监听 charId 变化 🔥🔥🔥
  useEffect(() => {
    // 强制重置状态，这样每次切换角色都会给 PNG/JPG 一次新的加载机会
    setImgFailed(false);
  }, [charId]); // 依赖数组只监听 charId
  
  const isSpeaking = state === 'speaking';
  const isThinking = state === 'thinking';

  // 1. 如果图片加载失败 (imgFailed) 或者当前是系统管理员 (sysadmin 必须用 SVG 界面)
  if (imgFailed || charId === 'sysadmin') {
      // 切换到原始的 SVG 渲染函数
      return renderOriginalSVG({ charId, isSpeaking, isThinking }); 
  }

  // 2. 尝试渲染 PNG/JPG 图片
  const imgSrc = `/${charId}.png`; // 假设图片名为 kurisu.png, shiki.png
  
  return (
    <div className={`w-full h-full relative flex items-center justify-center transition-all duration-300 ${isSpeaking ? 'scale-105' : 'scale-100'}`}>
      
      {/* 背景光晕 (说话时亮起) */}
      <div className={`absolute inset-0 rounded-full blur-xl transition-opacity duration-300 ${
          isSpeaking ? 'bg-cyan-500/30 opacity-100' : 'bg-transparent opacity-0'
      }`}></div>

      {/* 角色图片 */}
      <img 
        src={imgSrc} 
        alt={charId}
        // 关键：如果加载失败，设置 imgFailed 为 true，下次渲染走 SVG 逻辑
        onError={() => setImgFailed(true)} 
        className={`
            w-full h-full object-contain drop-shadow-2xl 
            transition-all duration-500 
            ${isSpeaking ? 'brightness-110 drop-shadow-[0_0_15px_rgba(0,255,255,0.5)]' : 'brightness-75 grayscale-[30%]'}
        `}
        // 添加呼吸动画
        style={{ animation: 'breath 3s ease-in-out infinite' }}
      />
      
      {/* 呼吸动画样式定义 */}
      <style>{`
        @keyframes breath { 0% { transform: translateY(0px); } 50% { transform: translateY(-3px); } 100% { transform: translateY(0px); } }
      `}</style>
    </div>
  );
};

// --- MAIN APP COMPONENT ---
export default function AmadeusApp() {
  const [activeChar, setActiveChar] = useState('sysadmin');
  const [connectionState, setConnectionState] = useState('disconnected');
  const [interactionState, setInteractionState] = useState('idle');
  const [inputLang, setInputLang] = useState('zh-CN'); 
  const [messages, setMessages] = useState([]);
  const [contextLimit, setContextLimit] = useState(() => parseInt(localStorage.getItem('amadeus_context_limit')) || 20);
  const [inputText, setInputText] = useState('');
  const [showLogs, setShowLogs] = useState(false);
  const [debugInfo, setDebugInfo] = useState('');
  const [logViewMode, setLogViewMode] = useState('chat'); // 'chat' 或 'diary
  const [settingsTab, setSettingsTab] = useState('neural'); // 默认显示 'neural' (AI设置)
  const [user, setUser] = useState(null);
  const [memorySynced, setMemorySynced] = useState(false);
  const [activeImages, setActiveImages] = useState([]);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [isTtsEnabled, setIsTtsEnabled] = useState(true); 
  const [speechRate, setSpeechRate] = useState(1.5); 
  const [aiProvider, setAiProvider] = useState('google'); // 'google' 或 'openai'
  const [aiBaseUrl, setAiBaseUrl] = useState('https://generativelanguage.googleapis.com'); // 或 api.openai.com
  const [aiModel, setAiModel] = useState('gemini-2.5-flash-preview-09-2025');
  // --- 👇 绘图引擎状态升级 (替换原有的 imageEngine 定义) 👇 ---
const [imageEngine, setImageEngine] = useState('pollinations'); // 默认用免费的
// 👇 [修改] 图片宽高 (默认竖屏 512x768)
const [imageWidth, setImageWidth] = useState(() => parseInt(localStorage.getItem('amadeus_img_w')) || 512);
const [imageHeight, setImageHeight] = useState(() => parseInt(localStorage.getItem('amadeus_img_h')) || 768);
// 1. DALL-E / 兼容 API 地址 (如硅基流动, OpenAI)
const [imageApiUrl, setImageApiUrl] = useState(() => localStorage.getItem('amadeus_image_api_url') || 'https://api.openai.com/v1/images/generations'); 
// 2. 绘图专用 Key
const [imageApiKey, setImageApiKey] = useState(() => localStorage.getItem('amadeus_image_api_key') || ''); 
// 3. 绘图模型名称 (例如 dall-e-3, flux, imagen-3)
const [imageModel, setImageModel] = useState(() => localStorage.getItem('amadeus_image_model') || 'dall-e-3');
// 4. Pollinations 镜像地址 (保留备用)
const [cloudImageUrl, setCloudImageUrl] = useState(() => localStorage.getItem('amadeus_cloud_image_url') || 'https://image.pollinations.ai/prompt/');
  const [showSettings, setShowSettings] = useState(false); 
  const [isCameraOn, setIsCameraOn] = useState(false);
  
  const [charModifiers, setCharModifiers] = useState({});
  const [currentScenario, setCurrentScenario] = useState(null);
  const [diaryContent, setDiaryContent] = useState(null);
  const [bondStats, setBondStats] = useState(null); 

  const [showDiaryModal, setShowDiaryModal] = useState(false);
  const [showBondModal, setShowBondModal] = useState(false);

  const [diaryHistory, setDiaryHistory] = useState([]);      // 全部内心 log
  const [bondHistory, setBondHistory] = useState([]);        // 全部 BOND 记录（以后用得上）
  
  const [suggestedTopics, setSuggestedTopics] = useState([]);
  const [giftData, setGiftData] = useState(null); 
  const [futureMailContent, setFutureMailContent] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // 👇 1. 用户名状态 (默认为空，等待读取)
  const [userName, setUserName] = useState(() => localStorage.getItem('amadeus_username') || '');
  // 👇👇👇 [新增] 专门用于名字输入框的临时状态
  const [tempName, setTempName] = useState('');
  const [userApiKey, setUserApiKey] = useState(() => localStorage.getItem('amadeus_api_key') || '');
  const [showNameModal, setShowNameModal] = useState(false);
  const [sysadminLocalLog, setSysadminLocalLog] = useState([]);
  // 1. 定义 BGM 静音状态
  const [isBgmMuted, setIsBgmMuted] = useState(false); 
  
  // 👇 [新增] 两个音量状态 (默认值：TTS 1.0, BGM 0.3)
  const [bgmVolume, setBgmVolume] = useState(0.3); 
  const [ttsVolume, setTtsVolume] = useState(1.0);

  // 👇👇👇 [新增] 登录系统状态 👇👇👇
  const [showLoginModal, setShowLoginModal] = useState(false); // 控制弹窗显示
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isRegisterMode, setIsRegisterMode] = useState(false); // 切换 登录/注册
  const [authError, setAuthError] = useState(''); // 显示错误信息
  // 👆👆👆 [新增结束] 👆👆👆
  // 👇 [新增] TTS 高级配置状态
  // 👇 [修改] TTS 配置字典 (Key 是角色ID，Value 是该角色的具体配置)
  const [ttsConfigMap, setTtsConfigMap] = useState(() => {
      return JSON.parse(localStorage.getItem('amadeus_tts_map') || '{}');
  });


  // --- 🛠️ HELPER: 获取当前角色+当前语言+当前引擎的最终配置 ---
const getTtsConfig = (charId, lang) => {
    // 1. 获取该角色的大表
    const charMap = ttsConfigMap[charId] || {};
    
    // 2. 获取该语言的配置区
    const langConfig = charMap[lang] || {};
    
    // 3. 确定当前激活的引擎
    const activeEngine = langConfig.activeEngine || 'native';
    
    // 4. 获取该引擎的具体参数
    const engineData = langConfig[activeEngine] || {};
    
    return {
        activeEngine, 
        ...engineData, 
        // 兜底默认值
        url: engineData.url || (activeEngine === 'local' ? 'http://127.0.0.1:9880/v1/audio/speech' : 'https://texttospeech.googleapis.com/v1/text:synthesize'),
        model: engineData.model || 'tts-1',
        voice: engineData.voice || 'default',
        speed: engineData.speed || 1.0,
        key: engineData.key || ''
    };
};
// 👆👆👆【粘贴结束】👆👆👆
  
  // 👇 [新增] 自定义音频播放器 Ref (用于播放 API 返回的音频)
  const audioPlayerRef = useRef(new Audio());
  

  // ✅ 新代码：传入第四个参数
// 逻辑：只要 connectionState 不是 'disconnected'，说明用户肯定点击了按钮，就算交互过了
  useBGM(activeChar, isBgmMuted, bgmVolume, connectionState !== 'disconnected');

  // 👇 2. 登录后检查数据库：同步名字、API Key 和 绘图设置
  useEffect(() => {
    if (user && isFirebaseActive) {
        const checkProfile = async () => {
            try {
                const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
                const snap = await getDoc(ref);
                
                if (snap.exists()) {
                    const data = snap.data();
                    
                    // --- A. 同步基础信息 ---
                    if (data.name) {
                        setUserName(data.name);
                        localStorage.setItem('amadeus_username', data.name);
                    } else {
                        setShowNameModal(true);
                    }
                    if (data.apiKey) {
                        setUserApiKey(data.apiKey);
                        localStorage.setItem('amadeus_api_key', data.apiKey);
                    }

                    // --- B. 同步绘图参数 (只同步参数，不同步引擎！) ---
                    // ✅ 1. 同步 Key
                    if (data.imageApiKey) {
                        setImageApiKey(data.imageApiKey);
                        localStorage.setItem('amadeus_image_api_key', data.imageApiKey);
                    }

                    // 👇 [新增] 同步画幅
                    // 👇 [修改] 只同步宽高，不要同步 imageRatio
                    if (data.imageWidth && data.imageHeight) {
                        setImageWidth(data.imageWidth);
                        setImageHeight(data.imageHeight);
                        localStorage.setItem('amadeus_img_w', data.imageWidth);
                        localStorage.setItem('amadeus_img_h', data.imageHeight);
                    }

                    // ✅ 2. 同步 URL
                    if (data.imageApiUrl) {
                        setImageApiUrl(data.imageApiUrl);
                        localStorage.setItem('amadeus_image_api_url', data.imageApiUrl);
                    }
                    // ✅ 3. 同步 模型名称
                    if (data.imageModel) {
                        setImageModel(data.imageModel);
                        localStorage.setItem('amadeus_image_model', data.imageModel);
                    }

                    // 👇 [新增] 同步上下文长度
                    if (data.contextLimit) {
                        setContextLimit(data.contextLimit);
                        localStorage.setItem('amadeus_context_limit', data.contextLimit);
                    }
                    
                    // ❌ 重点：这里不要写 setImageEngine(data.imageEngine)
                    // 这样每次刷新页面，它都会使用默认的 useState('pollinations')
                    // 👇 [修改] 同步 TTS 字典
                    if (data.ttsConfigMap) {
                        setTtsConfigMap(data.ttsConfigMap);
                        localStorage.setItem('amadeus_tts_map', JSON.stringify(data.ttsConfigMap));
                    }

                } else {
                    setShowNameModal(true);
                }
            } catch (e) {}
        };
        checkProfile();
    }
  }, [user]);

  // ... 在原有的 useEffect 后面增加这个 ...

  // 👇 [新增] 强制检查：如果本地没有名字，立刻弹窗 (无论是否在线)
  useEffect(() => {
    if (!userName) {
      setShowNameModal(true);
    }
  }, [userName]);

  // 👇 3. 保存名字的函数 (修复版：解决点击无反应的问题)
  const handleSaveName = async (name) => {
      if (!name.trim()) return;
      const finalName = name.trim();
      
      // 1. ✅ 优先更新本地状态和缓存，保证界面立刻响应
      setUserName(finalName);
      localStorage.setItem('amadeus_username', finalName);
      setShowNameModal(false); // ⚡ 移到这里：立刻关闭弹窗，不再等待数据库
      
      // 2. ✅ 异步同步到云端 (增加错误捕获，防止卡死)
      // 关键修复：排除 'local_guest'，因为访客没有数据库写入权限
      if (user && isFirebaseActive && user.uid !== 'local_guest') {
          try {
              const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
              await setDoc(ref, { name: finalName }, { merge: true });
          } catch (e) {
              console.warn("Name sync to cloud failed (Offline or Permission):", e);
              // 这里失败没关系，因为本地已经保存了，下次登录会自动读取
          }
      }
  };

  // 👇 [新增] 保存记忆深度的函数
  const handleSaveContextLimit = async (val) => {
      const limit = parseInt(val);
      setContextLimit(limit);
      localStorage.setItem('amadeus_context_limit', limit);
      
      if (user && isFirebaseActive) {
          const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
          // 存入云端
          await setDoc(ref, { contextLimit: limit }, { merge: true }).catch(e=>{});
      }
  };

  // --- 👇 补上这个缺失的函数 👇 ---
  const handleSaveApiKey = (key) => {
      // 1. 更新状态，让输入框能显示你打的字
      setUserApiKey(key);
      
      // 2. 保存到本地缓存，刷新页面不丢失
      localStorage.setItem('amadeus_api_key', key);
      
      // 3. (可选) 如果登录了，同步到云端
      if (user && isFirebaseActive) {
          const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
          setDoc(ref, { apiKey: key }, { merge: true }).catch(e=>{});
      }
  };

  // --- ☁️ SAVE KEY TO CLOUD ---
  // --- 🎨 绘图设置保存函数 ---


const handleSaveImageApiKey = async (key) => {
    const val = key.trim();
    setImageApiKey(val);
    localStorage.setItem('amadeus_image_api_key', val);
    // 同步到 Firebase (如果已登录)
    if (user && isFirebaseActive) {
        const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
        await setDoc(ref, { imageApiKey: val }, { merge: true }).catch(e=>{});
    }
};

const handleSaveImageApiUrl = async (url) => {
    const val = url.trim();
    setImageApiUrl(val);
    localStorage.setItem('amadeus_image_api_url', val);
    if (user && isFirebaseActive) {
        const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
        await setDoc(ref, { imageApiUrl: val }, { merge: true }).catch(e=>{});
    }
};

// 4. 保存模型名称 (升级版：支持云端同步)
const handleSaveImageModel = async (model) => {
    const val = model.trim();
    setImageModel(val);
    localStorage.setItem('amadeus_image_model', val); // 本地保存
    
    // 👇 关键：同步到 Firebase 云端！
    if (user && isFirebaseActive) {
        const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
        // 使用 merge: true 防止覆盖其他数据
        await setDoc(ref, { imageModel: val }, { merge: true }).catch(e => console.error("Sync failed:", e));
    }
};

// 5. [修改] 保存分辨率设置
  const handleSaveImageSize = async (w, h) => {
      setImageWidth(w);
      setImageHeight(h);
      localStorage.setItem('amadeus_img_w', w);
      localStorage.setItem('amadeus_img_h', h);
      
      if (user && isFirebaseActive) {
          const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
          // 存入云端
          await setDoc(ref, { imageWidth: w, imageHeight: h }, { merge: true }).catch(e=>{});
      }
  };

  // 👇 [修改] 保存当前角色的 TTS 设置
  // 👇 [修改] 保存函数：支持多语言 + 多引擎隔离
  // 参数：targetEngine (你要修改哪个引擎的数据), newData (你要存的数据对象)
  const handleSaveTtsProfile = (targetEngine, newData) => {
      setTtsConfigMap(prev => {
          // 1. 深拷贝旧数据 (防止修改 State 引用)
          const newMap = JSON.parse(JSON.stringify(prev));
          
          // 2. 确保层级存在
          if (!newMap[activeChar]) newMap[activeChar] = {};
          if (!newMap[activeChar][inputLang]) newMap[activeChar][inputLang] = {};
          
          const langScope = newMap[activeChar][inputLang];

          // 3. 更新 "当前激活的是哪个引擎"
          langScope.activeEngine = targetEngine;

          // 4. 更新该引擎的具体参数
          // 逻辑：取出旧参数，合并新参数
          langScope[targetEngine] = {
              ...(langScope[targetEngine] || {}), // 保留没变的字段
              ...newData                          // 覆盖变化的字段
          };

          // 5. 持久化
          localStorage.setItem('amadeus_tts_map', JSON.stringify(newMap));
          if (user && isFirebaseActive) {
              const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
              setDoc(ref, { ttsConfigMap: newMap }, { merge: true }).catch(e=>{});
          }
          
          return newMap;
      });
  };

  const chatEndRef = useRef(null);
  const logEndRef = useRef(null); // 👈 [新增] 用于日志底部定位
  const recognitionRef = useRef(null);
  const synthRef = useRef(window.speechSynthesis);
  // 👇 [新增] 用来记录当前图片生成的 "批次 ID"
  const currentImgSessionRef = useRef(0);
  const userVideoRef = useRef(null);
  const canvasRef = useRef(null); 
  const userRef = useRef(null);


  const currentChar = CHARACTERS[activeChar];
  const themeColorClass = `text-${currentChar.theme}-500`;
  const themeBorderClass = `border-${currentChar.theme}-500`;
  const themeBgClass = `bg-${currentChar.theme}-900`;
  

  useEffect(() => {
    if (isFirebaseActive && auth) {
        // 仅监听用户登录状态变化，等待用户手动点击登录按钮
        const unsubscribe = onAuthStateChanged(auth, (u) => { 
            setUser(u); 
            userRef.current = u; 
            if (u) setMemorySynced(false); // 登录成功后，开始同步内存
        });
        return () => unsubscribe();
    } else {
        setMemorySynced(true);
    }
  }, []);

  useEffect(() => {
  if (!user) return;
  setMemorySynced(false);

  // 切角色时，先清空跟角色相关的 UI 状态
  // 1. 核心修复：切人时 ID + 1，让上一个角色没画完的图全部作废
  currentImgSessionRef.current += 1;

  // 2. 视觉清理：立刻清空屏幕上还留着的图片和 Loading 状态
  setActiveImages([]); 
  setIsGeneratingImage(false);

  setMessages([]);
  setGiftData(null);
  setFutureMailContent(null);
  setSuggestedTopics([]);
  setDiaryHistory([]);          // ⭐ 新增

  setShowDiaryModal(false);
  setShowBondModal(false);

  // 🔥🔥🔥 [修复] 切换角色时，彻底切断语音并清空队列 🔥🔥🔥
    // 1. 停止浏览器原生语音
    if (synthRef.current) synthRef.current.cancel();
    
    // 2. 停止自定义播放器 (GPT-SoVITS / Google)
    if (audioPlayerRef.current) { 
        audioPlayerRef.current.pause(); 
        audioPlayerRef.current.currentTime = 0; // 关键：重置进度
        audioPlayerRef.current.src = "";        // 关键：清空源，防止缓存
    }

    // 3. 🔴 这一步你漏了：如果你没有定义 ttsQueueRef，请先在组件头部定义它
    // 如果你已经定义了，这里必须清空，否则切到新角色后，旧角色的下一句话会冒出来
    // ttsQueueRef.current = [];     
    // isTtsActiveRef.current = false; 

    setInteractionState('idle');
  // 🟢 分支 A: 访客/离线模式 (读取 LocalStorage)
  if (user.uid === 'local_guest') {
      // 1. 读取聊天记录
      const localChat = localStorage.getItem(`amadeus_local_chat_${activeChar}`);
      if (localChat) {
         try { 
              // ❌ 旧代码可能也有 slice
              const loadedMessages = JSON.parse(localChat);
              // ✅ 确保这里加载的是全部，而不是切片
              setMessages(loadedMessages); 
          } catch(e) {}
      } else {
          setMessages([]);
      }

      // 2. 读取日记历史
      const localDiary = localStorage.getItem(`amadeus_local_diary_${activeChar}`);
      if (localDiary) {
          try { setDiaryHistory(JSON.parse(localDiary)); } catch(e) {}
      }

      // 3. 读取最新状态 (User Profile 模拟)
      const localProfile = localStorage.getItem('amadeus_local_profile') || '{}';
      try {
          const profileData = JSON.parse(localProfile);
          setDiaryContent(profileData[`latest_diary_${activeChar}`] || null);
          setBondStats(profileData[`latest_bond_${activeChar}`] || null);
      } catch(e) {}
      
      setMemorySynced(true);
      return; // ⛔ 结束，不执行下面的 Firebase 逻辑
  }
  // 1. 订阅当前角色的聊天记录
  const docRef = doc(
    db,
    'artifacts',
    appId,
    'users',
    user.uid,
    'amadeus_data',
    `chat_history_${activeChar}`
  );

  const unsubscribe = onSnapshot(docRef, (snapshot) => {
    if (snapshot.exists()) {
      const data = snapshot.data();
      // 🔥 核心修复：确保 setMessages 被调用，且处理 Array 缺失的情况
      // 只要文档存在，就读取 messages，如果 messages 字段缺失或不是数组，则用空数组 [] 代替
      const loadedMessages = Array.isArray(data.messages) ? data.messages : [];
      setMessages(loadedMessages); 
      setMemorySynced(true);
    } else {
      // 如果文档不存在，只在前端显示空列表，不再往数据库写空的 []
      setMessages([]); 
      setMemorySynced(true);
    }
  });

  // 2. 加载该角色最新的 diary / bond 报告
  const loadReports = async () => {
    try {
      const ref = doc(
        db,
        'artifacts',
        appId,
        'users',
        user.uid,
        'user_profile',
        'info'
      );
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data();
        setDiaryContent(data[`latest_diary_${activeChar}`] || null);
        setBondStats(data[`latest_bond_${activeChar}`] || null);
      }
    } catch (e) {
      console.warn('Failed to load reports:', e);
    }
  };

  const loadDiaryHistory = async () => {
    if (!isFirebaseActive) return;
    try {
      const diaryRef = doc(
        db,
        'artifacts',
        appId,
        'users',
        user.uid,
        'amadeus_data',
        `diary_${activeChar}`
      );
      const snap = await getDoc(diaryRef);
      if (snap.exists()) {
        const data = snap.data();
        // entries 是我们刚才在 generateDiary 里写进去的数组
        if (Array.isArray(data.entries)) {
          setDiaryHistory(data.entries);
        } else {
          setDiaryHistory([]);
        }
      } else {
        setDiaryHistory([]);
      }
    } catch (e) {
      console.error('loadDiaryHistory failed', e);
      setDiaryHistory([]);
    }
  };


  loadReports();
  loadDiaryHistory();   // ⭐ 新增

  return () => {
    // cleanup 时安全调用
    unsubscribe();
  };
}, [user, activeChar]);


    // 缓存 SysAdmin 的对话，用于离线模式给其他角色注入命令
  useEffect(() => {
    if (activeChar === 'sysadmin') {
      setSysadminLocalLog(messages);
    }
  }, [activeChar, messages]);


  // --- 🎤 VOICE RECOGNITION SETUP (Fixed for Real-time Input) ---
  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = true; // Keep listening even after a pause
      recognition.interimResults = true; // Show text WHILE speaking, not just at the end
      recognition.lang = inputLang; 

      recognition.onresult = (event) => {
        let finalTranscript = '';
        let interimTranscript = '';

        // 🔴 核心修复：把 let i = event.resultIndex 改为 let i = 0
        // 这样每次有新声音时，都会重新把这一轮所有的识别结果拼起来，就不会丢字了
        for (let i = 0; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          } else {
            interimTranscript += event.results[i][0].transcript;
          }
        }

        // Update input box
        if (finalTranscript || interimTranscript) {
            // 如果你想让语音输入变成“追加”模式（不覆盖你已经打好的字），可以用下面这种写法：
            //setInputText(prev => prev + finalTranscript + interimTranscript); 
            // 但目前的写法是覆盖模式（适合纯语音输入），只要改成 i=0 就能修复“顶掉”的问题。
             setInputText(finalTranscript + interimTranscript);
        }
      };

      recognition.onend = () => {
        // If listening stopped unexpectedly, restart it if state is still 'listening'
        if (interactionState === 'listening') {
            try { recognition.start(); } catch(e) { setInteractionState('idle'); }
        } else {
            setInteractionState('idle');
        }
      };

      recognition.onerror = (event) => {
        console.error("Speech recognition error", event.error);
        if (event.error === 'not-allowed') {
            alert("Please allow microphone access!");
            setInteractionState('idle');
        }
      };

      recognitionRef.current = recognition;
    }
  }, [inputLang]);

  const logDebug = (msg) => { console.log(msg); setDebugInfo(prev => prev + '\n' + msg); };
  const warmupAudioEngine = () => { if (!synthRef.current) return; try { if(synthRef.current.paused) synthRef.current.resume(); synthRef.current.speak(new SpeechSynthesisUtterance(' ')); } catch(e){} };

  // --- 🚀 SYSADMIN OMNISCIENCE ---
  const fetchGlobalLogs = async () => {
      if (!user || !isFirebaseActive) return "[SYSTEM]: Offline Mode. Data simulated.";
      let logs = "--- [GLOBAL SURVEILLANCE REPORT] ---\n";
      const charKeys = Object.keys(CHARACTERS).filter(k => k !== 'sysadmin');
      for (const cid of charKeys) {
          try {
              const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_${cid}`);
              const snap = await getDoc(ref);
              if (snap.exists()) {
                  const msgs = (snap.data().messages || []).slice(-5);
                  if (msgs.length > 0) {
                      logs += `\n[${CHARACTERS[cid].name}]:\n`;
                      // 把 'Rawriet' 换成 userName
                      msgs.forEach(m => logs += `  ${m.role === 'user' ? userName : 'She'}: "${m.text.substring(0,100)}..."\n`);
                  }
              }
          } catch (e) {}
      }
      return logs;
  };

  // --- 🤖 万能 AI 调用函数 (Universal AI Adapter) ---
// 这个函数能同时兼容 Google Gemini 和 OpenAI格式 (GPT, DeepSeek, Moonshot, Ollama)
const callUniversalAI = async (prompt, includeImage = null) => {
    setIsAnalyzing(true);

    // ==================================================================================
    // ⚙️ 配置区域 (关键！)
    // 为了让设置生效，请确保你在 App 组件头部定义了对应的 useState 变量 (aiProvider, aiBaseUrl, aiModel)
    // ==================================================================================
    
    // 1. 获取 Key (优先用用户的，没有则用默认的)
    const activeKey = userApiKey.trim() || defaultApiKey;
    
    // 2. 获取当前模式 (从 State 读取，如果还没写 State，这里默认回退到 'google')
    // 注意：这里的 aiProvider, aiBaseUrl, aiModel 需要你在组件里定义
    const currentProvider = (typeof aiProvider !== 'undefined') ? aiProvider : 'google'; 
    const currentBaseUrl = (typeof aiBaseUrl !== 'undefined') ? aiBaseUrl : 'https://generativelanguage.googleapis.com';
    const currentModel = (typeof aiModel !== 'undefined' && aiModel.trim() !== '') 
    ? aiModel 
    : 'gemini-2.5-flash-preview-09-2025';

    // 安全检查：除了本地 Ollama，其他都需要 Key
    if (!activeKey && currentProvider !== 'ollama') {
        alert("⚠️ SYSTEM CRITICAL: No API Key available.");
        setIsAnalyzing(false);
        return null;
    }

    try {
        let responseText = "";

        // =================================================
        // 🟢 分支 A: OpenAI 通用标准 
        // (适用于: GPT-4, DeepSeek, Kimi, Local Ollama 等绝大多数模型)
        // =================================================
        if (currentProvider === 'openai') {
            const payload = {
                model: currentModel,
                messages: [{ role: "user", content: prompt }],
                temperature: 0.7
            };

            // 图片处理 (OpenAI 格式)
            if (includeImage) {
                // 确保有 data: 前缀
                const imgData = includeImage.startsWith('data:') ? includeImage : `data:image/jpeg;base64,${includeImage}`;
                payload.messages[0].content = [
                    { type: "text", text: prompt },
                    { type: "image_url", image_url: { url: imgData } }
                ];
            }

            // 处理 URL 尾部斜杠，拼接 chat/completions
            const cleanBaseUrl = currentBaseUrl.endsWith('/') ? currentBaseUrl.slice(0, -1) : currentBaseUrl;
            const finalUrl = `${cleanBaseUrl}/chat/completions`;

            const res = await fetch(finalUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${activeKey}` // OpenAI 必须用 Bearer
                },
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error?.message || `OpenAI Error ${res.status}`);
            }
            const data = await res.json();
            responseText = data.choices[0].message.content;
        }

        // =================================================
        // 🔵 分支 B: Google Gemini 原生协议
        // (保留了你之前代码里那套完善的错误拦截逻辑)
        // =================================================
        else if (currentProvider === 'google') {
             const parts = [{ text: prompt }];
             if (includeImage) {
                 // Gemini 只需要 Base64 数据部分，不需要 data:image... 前缀
                 const cleanBase64 = includeImage.includes('base64,') ? includeImage.split('base64,')[1] : includeImage;
                 parts.push({ inlineData: { mimeType: "image/jpeg", data: cleanBase64 } });
             }
             
             // 这里的 URL 是 Google 专用的
             const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${currentModel}:generateContent?key=${activeKey}`, {
                method: 'POST', 
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    contents: [{ role: 'user', parts }],
                    safetySettings: [
                        { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
                        { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
                        { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
                        { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" }
                    ]
                })
             });

             // 🚨 Google 专用错误处理 (保留你之前的逻辑)
             if (!res.ok) {
                const errData = await res.json();
                const status = res.status;
                let errorMsg = `API Error (${status})`;
                if (status === 400) errorMsg = "API Key 无效或已过期！";
                else if (status === 429) errorMsg = "官方配额耗尽 (429)，请稍后再试。";
                else if (status === 404) errorMsg = "模型名称不存在 (404)，请在设置中检查模型名。";
                
                // 如果是用默认 Key 且报错，弹窗提示
                if (!userApiKey.trim() && (status === 400 || status === 429)) {
                    alert(`⚠️ 公共 Key 失效: ${errorMsg}\n请在设置中填入您自己的 Key。`);
                }
                throw new Error(errorMsg);
             }

             const data = await res.json();
             if (data.promptFeedback?.blockReason) return "[SYSTEM]: ⛔ 话题被安全系统拦截。";
             responseText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        }

        return responseText;

    } catch (e) { 
        console.error("AI Call Failed:", e); 
        // 只有不是“用户手动取消”的错误才弹窗
        if (e.name !== 'AbortError') {
             alert(`连接错误: ${e.message}`);
        }
        return null; 
    } finally { 
        setIsAnalyzing(false); 
    }
};

  const generateDiary = async () => {
    if (messages.length === 0) return;
    setIsAnalyzing(true);
    const recentLogs = messages.slice(-20).map(m => `${m.role === 'user' ? userName : currentChar.name}: ${m.text}`).join('\n');
    const prompt = `Act as ${currentChar.name}. Write private diary about ${userName} based on:\n${recentLogs}\nLang: ${inputLang}.`;
    
    // 调用 AI
    const res = await callUniversalAI(prompt);
    
    if (res) {
        setDiaryContent(res);
        setShowDiaryModal(true);

        // 准备新条目
        const newEntry = {
            text: res,
            timestamp: Date.now(),
        };
        // 更新前端状态
        setDiaryHistory((prev) => [...prev, newEntry]);

        // 💾 保存逻辑
        if (user) {
            // 🟢 分支 A: 访客/离线模式 (保存到 LocalStorage)
            if (user.uid === 'local_guest') {
                // 1. 保存日记历史 (追加到数组)
                const localKey = `amadeus_local_diary_${activeChar}`;
                const currentHistory = JSON.parse(localStorage.getItem(localKey) || '[]');
                currentHistory.push(newEntry);
                localStorage.setItem(localKey, JSON.stringify(currentHistory));

                // 2. 保存最新日记摘要 (用于 Profile 注入)
                const profile = JSON.parse(localStorage.getItem('amadeus_local_profile') || '{}');
                profile[`latest_diary_${activeChar}`] = res;
                localStorage.setItem('amadeus_local_profile', JSON.stringify(profile));
            } 
            // 🔵 分支 B: 在线模式 (保存到 Firebase)
            else if (isFirebaseActive) {
                const infoRef = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
                await setDoc(infoRef, { [`latest_diary_${activeChar}`]: res }, { merge: true });

                const diaryRef = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `diary_${activeChar}`);
                await setDoc(diaryRef, { entries: arrayUnion(newEntry) }, { merge: true });
            }
        }
    }
  };

  const generateTopics = async () => {
    // 1. 同样获取最近记录
    const logs = messages.slice(-10).map(m => `${m.role === 'user' ? userName : currentChar.name}: ${m.text}`).join('\n');
    
    // 2. ⚡ 核心修改：Guideline 不再强制语气，而是强调“语境逻辑”
    const prompt = `
      Analyze the conversation history between ${userName} (User) and ${currentChar.name} (AI).
      
      TASK: Generate 3 distinct, natural response options for ${userName} based on the CURRENT SITUATION.
      
      ADAPTIVE GUIDELINES (Do not strictly follow a template, adapt to context):
      - If ${currentChar.name} asked a question, provide different answers (e.g., Yes / No / Evasion).
      - If the conversation is stalling, provide a topic switch or a new question.
      - If the mood is emotional, provide appropriate emotional reactions (Comfort / Coldness / Surprise).
      - OPTIONS MUST BE DISTINCT: Don't make 3 similar responses. Make them lead the story in different directions.
      
      Constraint:
      1. Keep sentences concise (under 20 words).
      2. Output Language: ${inputLang} (Must match user's language).
      
      [HISTORY]:
      ${logs}
      
      FORMAT: Return ONLY a raw JSON Array of strings. 
      Example: ["I don't think so.", "Tell me more about that.", "Let's go somewhere else."]
    `;

    // 3. 调用部分保持不变
    const res = await callUniversalAI(prompt);
    
    try { 
      const jsonMatch = res.match(/\[.*\]/s);
      if (!jsonMatch) throw new Error("No JSON found");
      
      const json = JSON.parse(jsonMatch[0]);
      const validTopics = Array.isArray(json) ? json.map(String) : [];
      setSuggestedTopics(validTopics); 
    } catch(e){
      console.error("Topics/Reply Gen Error:", e);
    }
  };

  const scanBond = async () => {
    const logs = messages.slice(-15).map(m => `${m.role}: ${m.text}`).join('\n');
    const res = await callUniversalAI(`Analyze relationship. JSON: { "score": 0-100, "mood": "string", "thought": "string" }. \n${logs}`);
    
    try { 
        // 1. 解析 JSON
        const jsonMatch = res.match(/\{.*\}/s);
        if (!jsonMatch) throw new Error("AI未返回有效的JSON格式");
        
        const bondData = JSON.parse(jsonMatch[0]);
        setBondStats(bondData);
        setShowBondModal(true);

        // 2. 准备日志条目
        const newEntry = {
            text: `[BOND ANALYSIS] Score: ${bondData.score} | Mood: ${bondData.mood} | "${bondData.thought}"`,
            timestamp: Date.now(),
        };

        // 💾 保存逻辑
        if (user) {
            // 🟢 分支 A: 访客/离线模式 (保存到 LocalStorage)
            if (user.uid === 'local_guest') {
                // 1. 保存最新 Bond 状态
                const profile = JSON.parse(localStorage.getItem('amadeus_local_profile') || '{}');
                profile[`latest_bond_${activeChar}`] = bondData;
                localStorage.setItem('amadeus_local_profile', JSON.stringify(profile));

                // 2. 将分析结果作为一条特殊日记保存
                const localKey = `amadeus_local_diary_${activeChar}`;
                const currentHistory = JSON.parse(localStorage.getItem(localKey) || '[]');
                currentHistory.push(newEntry);
                localStorage.setItem(localKey, JSON.stringify(currentHistory));
            }
            // 🔵 分支 B: 在线模式 (保存到 Firebase)
            else if (isFirebaseActive) {
                const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
                await setDoc(ref, { [`latest_bond_${activeChar}`]: bondData }, { merge: true });

                const diaryRef = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `diary_${activeChar}`);
                await setDoc(diaryRef, { entries: arrayUnion(newEntry) }, { merge: true });
            }
        }

    } catch(e){
        console.error("Bond Scan Error:", e);
        alert("分析失败，AI 返回格式错误或网络问题。");
    }
  };

  const triggerEvent = async () => {
    // 1. 获取最近 15 条聊天记录作为背景
    const logs = messages.slice(-15).map(m => `${m.role}: ${m.text}`).join('\n');
    
    // 🔧 修改点：在 Prompt 里明确加上图片格式说明
    const prompt = `Act as ${currentChar.name}. Based on the recent conversation below, start a relevant roleplay event or sudden plot twist. 
    If the context is empty, create a new random scenario.
    
    INSTRUCTIONS:
    1. Keep it dramatic but natural.
    2. If the scene involves a visual change or a specific item, you can generate an image using this format: **[IMG: description in English]**.
    3. Lang: ${inputLang}.
    
    [RECENT LOGS]:
    ${logs}`;

    // 3. 调用 AI
    const res = await callUniversalAI(prompt);
    if (res) handleSendMessageWithPayload(res, true);
  };

  const generateGift = async () => {
    // 🔧 修改点：
    // 1. 明确要求 "message" 字段使用 ${inputLang} (用户当前语言)
    // 2. 明确要求 "prompt" 字段使用 English (因为绘图模型听不懂中文)
    const prompt = `
      Act as ${currentChar.name}. 
      Pick a special gift for ${userName}. 
      Return a RAW JSON object with this format:
      { 
        "prompt": "Detailed visual description of the gift in English (for DALL-E)", 
        "message": "A short, sweet message to ${userName} in ${inputLang}" 
      }
    `;

    const res = await callUniversalAI(prompt);
    
    try {
        // 尝试提取 JSON
        const jsonMatch = res.match(/\{[\s\S]*\}/);
        if (!jsonMatch) throw new Error("No JSON found");

        const json = JSON.parse(jsonMatch[0]);
        
        // 开始生成
        generateImage(json.prompt, (url) => {
            setGiftData({ 
                image: url, 
                message: json.message // 这里现在会是中文了
            });
        });
    } catch(e){
        console.error("Gift Gen Error:", e);
        alert("礼物准备失败，请再试一次。");
    }
  };

  const receiveFutureMail = async () => {
    const res = await callUniversalAI(`Act as future ${currentChar.name}. Write letter to ${userName}. Lang: ${inputLang}.`);
    if (res) setFutureMailContent(res);
  };

  // const generateImage = async (prompt, callback) => {
  //   setIsGeneratingImage(true);
  //   try {
  //     const response = await fetch(`https://image.pollinations.ai/prompt/${safePrompt}?width=512&height=768&nologo=true&seed=${Math.floor(Math.random() * 1000)}`, {
  //         method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instances: [{ prompt }], parameters: { sampleCount: 1 } })
  //     });
  //     const data = await response.json();
  //     if (data.predictions?.[0]?.bytesBase64Encoded) {
  //       const url = `data:image/png;base64,${data.predictions[0].bytesBase64Encoded}`;
  //       if (callback) callback(url); else setActiveImage(url);
  //     }
  //   } catch(e) {} finally { setIsGeneratingImage(false); }
  // };


  // --- 🎨 DUAL IMAGE ENGINE (Cloud + Local) ---
  // --- 🎨 全能绘图引擎 (支持 Local, Pollinations, OpenAI, Google) ---
  const generateImage = async (prompt, callback, isEmoji = false, sessionId) => {
    setIsGeneratingImage(true);
    // setActiveImage(null); 
    let displayUrl = null;

    // 🔥 [核心修改] 尺寸适配器
    // 1. Local / Pollinations: 直接用你填的数字 (最自由)
    const targetW = imageWidth;
    const targetH = imageHeight;
    
    // 🎨 核心修改：如果是表情包，强制注入 Q版/贴纸 提示词
    // 否则保持原来的 精致/动漫 提示词
    let styleSuffix = "";
    if (isEmoji) {
        styleSuffix = ", (chibi style:1.3), sticker type, vector art, white background, intense emotion, cute, simple details, headshot, emoji style, flat color";
    } else {
        styleSuffix = ", (masterpiece:1.2), best quality, highres, anime style, detailed background, 8k";
    }

    // 2. OpenAI (DALL-E 3): 只能选 3 种，我们根据你的宽高比自动匹配最接近的
    let openaiSize = "1024x1024";
    if (targetW > targetH) openaiSize = "1792x1024"; // 横屏
    else if (targetH > targetW) openaiSize = "1024x1792"; // 竖屏

    // 3. Google (Imagen): 需要 "3:4" 这种比例字符串
    // 简单的自动计算逻辑
    let googleRatio = "1:1";
    const ratio = targetW / targetH;
    if (ratio > 1.5) googleRatio = "16:9";
    else if (ratio > 1.1) googleRatio = "4:3";
    else if (ratio < 0.7) googleRatio = "9:16";
    else if (ratio < 0.9) googleRatio = "3:4";

    try {
      const finalPrompt = prompt + styleSuffix; // 拼接最终提示词
        /// 🔹 1. LOCAL SD 模式
    if (imageEngine === 'local') {
        const sdUrl = "http://127.0.0.1:7860/sdapi/v1/txt2img";
        const payload = {
            prompt: finalPrompt,
            negative_prompt: "NSFW, lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry",
            steps: 20, 
            cfg_scale: 7, 
            
            // ✅ 修复：使用我们在函数开头定义的动态变量
            width: targetW,   
            height: targetH,  
            
            sampler_name: "Euler a", 
            seed: -1
        };

        try {
            const response = await fetch(sdUrl, {
                method: 'POST', 
                headers: { 'Content-Type': 'application/json' }, 
                body: JSON.stringify(payload)
            });
            
            if (!response.ok) throw new Error("Local SD Error (Check 127.0.0.1:7860)");
            const data = await response.json();
            
            if (data.images?.[0]) {
                displayUrl = `data:image/png;base64,${data.images[0]}`;
            }
        } catch (e) {
            console.warn("Local SD Failed:", e);
            alert("本地 SD 连接失败，请检查后台是否开启 --api 参数。");
        }
    }
        
        // 🔹 2. POLLINATIONS 模式 (免费/无需Key)
        // 🔹 2. POLLINATIONS 模式 (免费/无需Key)
        else if (imageEngine === 'pollinations') {
            const safePrompt = encodeURIComponent(finalPrompt);
            const randomSeed = Math.floor(Math.random() * 100000);
            
            // ✅ 修复：使用 targetW 和 targetH 变量
            // 注意：Pollinations 有时对 extreme aspect ratio 支持不好，但标准比例没问题
            const fetchUrl = `${cloudImageUrl}${safePrompt}?width=${targetW}&height=${targetH}&nologo=true&seed=${randomSeed}&model=flux`; 
            // 小贴士：加上 &model=flux 可以强制使用画质更好的 Flux 模型，通常对分辨率支持更好
            
            const response = await fetch(fetchUrl);
            if (!response.ok) throw new Error("Pollinations API Error");
            const blob = await response.blob();
            displayUrl = URL.createObjectURL(blob);
        }

        // 🔹 3. OPENAI / 兼容接口 (DALL-E, FLUX 等)
        else if (imageEngine === 'openai') {
            if (!imageApiKey) throw new Error("API Key Required for this engine.");
            
            const targetModel = imageModel && imageModel.trim() ? imageModel : "dall-e-3";
            
            // 🔥 [修复] 尺寸策略分离
            // 如果模型名字包含 'dall-e-3'，必须用死板的标准尺寸
            // 如果是其他模型 (如 flux, stable-diffusion)，直接用用户自定义的 "宽x高" 字符串
            const finalSize = targetModel.includes('dall-e-3') 
                ? openaiSize 
                : `${targetW}x${targetH}`;

            const payload = {
                model: targetModel, 
                prompt: finalPrompt,
                n: 1,
                size: finalSize, // 👈 DALL-E 用标准，Flux 用自由
                response_format: "b64_json" 
            };
            
            
            const response = await fetch(imageApiUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": `Bearer ${imageApiKey}` },
                body: JSON.stringify(payload)
            });
            
            if (!response.ok) {
                const err = await response.json().catch(() => ({}));
                throw new Error(err.error?.message || `API Error ${response.status}`);
            }
            
            const data = await response.json();
            console.log("🎨 API返回原始数据:", data); // 👈 这一行能帮你在控制台看到真相

            // 🔥🔥🔥 核心修复：全能解析逻辑 🔥🔥🔥
            // 情况 A: 标准 OpenAI Base64
            if (data.data?.[0]?.b64_json) {
                displayUrl = `data:image/png;base64,${data.data[0].b64_json}`;
            } 
            // 情况 B: 标准 OpenAI URL (SiliconFlow 经常给这个)
            else if (data.data?.[0]?.url) {
                displayUrl = data.data[0].url;
            }
            // 情况 C: 非标准格式 (有些接口直接扔在 images 数组里)
            else if (data.images?.[0]?.url) {
                displayUrl = data.images[0].url;
            }
            // 情况 D: 纯 URL 字符串 (极少数情况)
            else if (typeof data.url === 'string') {
                displayUrl = data.url;
            }
        }

        // 🔹 4. GOOGLE IMAGEN (通过 Gemini API)
        else if (imageEngine === 'google') {
            if (!imageApiKey) throw new Error("Google API Key Required.");

            // ✅ 修改点：动态构建 URL
            // 1. 获取模型名，默认为 Imagen 3
            const targetModel = imageModel && imageModel.trim() ? imageModel : "imagen-3.0-generate-001";
            
            // 2. 动态拼接 URL (注意：Key 既可以放在 Header 也可以放在 URL，这里为了保险放在 URL 里)
            // 文档地址：https://generativelanguage.googleapis.com/v1beta/models/[MODEL_NAME]:predict
            const targetUrl = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:predict?key=${imageApiKey}`;
            
            const payload = {
                instances: [{ prompt: finalPrompt }],
                parameters: { 
                    sampleCount: 1, 
                    aspectRatio: "3:4", 
                    // includeRaiReasoning: true // 调试用
                }
            };

            const response = await fetch(targetUrl, {
                method: "POST",
                headers: { 
                    "Content-Type": "application/json"
                    // "x-goog-api-key": imageApiKey // Key 已经在 URL 里了，这里可以省略，防止跨域问题
                },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                const errData = await response.json().catch(()=>({}));
                throw new Error(errData.error?.message || `Google Error ${response.status}`);
            }
            
            const data = await response.json();
            if (data.predictions?.[0]?.bytesBase64Encoded) {
                // Imagen 有时返回 mimeType，有时不返回，默认 png
                const mime = data.predictions[0].mimeType || "image/png";
                displayUrl = `data:${mime};base64,${data.predictions[0].bytesBase64Encoded}`;
            } else {
                throw new Error("生成成功但无图片数据 (可能被 Safety Filter 拦截)");
            }
        }
        
        // 🔥🔥🔥 [核心修改] 验证 ID 是否过期 🔥🔥🔥
        // 如果传入的 sessionId 不等于当前最新的 ID，说明用户已经开启了新对话
        if (sessionId && sessionId !== currentImgSessionRef.current) {
            console.log("丢弃过期图片:", prompt);
            return; // ⛔ 直接退出，什么都不做
        }
        // === 统一完成 === 
        if (displayUrl) {
            // ✅ 回调优先 (给礼物功能用的)
            if (callback) {
                callback(displayUrl);
            } else {
                // 🔥 核心修改：追加模式
                // 存一个对象，包含 url 和 type (方便前端判断是渲染大图还是小表情)
                setActiveImages(prev => [
                    ...prev, 
                    { url: displayUrl, type: isEmoji ? 'emoji' : 'image', timestamp: Date.now() }
                ]);
            }
        }
                } catch (e) {
                    console.error("Image Gen Failed:", e);
                    alert(`绘图失败 (${imageEngine}): ${e.message}`);
                } finally {
                    // 只有当 ID 匹配时，才关闭 loading (避免旧请求关闭了新请求的 loading)
                  if (!sessionId || sessionId === currentImgSessionRef.current) {
                        setIsGeneratingImage(false);
                  }
                }
            };


  const handleSendMessageWithPayload = (payload, isAi = false) => {
    const msg = {
      role: isAi ? 'model' : 'user',
      text: payload,
      timestamp: Date.now(),
    };

    // 1. 更新前端列表
    setMessages((p) => [...p, msg]);

    // 2. 存入 Firebase
    if (user && isFirebaseActive) {
      const docRef = doc(
        db,
        'artifacts',
        appId,
        'users',
        user.uid,
        'amadeus_data',
        `chat_history_${activeChar}`
      );
      setDoc(
        docRef,
        { messages: arrayUnion(msg) },
        { merge: true }
      );
    }

    // 3.如果是 AI 发的消息，需要进行“智能处理”
    if (isAi) {
        // A) 检测是否有图片标签 [IMG: ...]
        const imgMatch = payload.match(/\[IMG:\s*(.*?)\]/);
        if (imgMatch) {
            // 如果发现了图片标签，调用生图函数
            generateImage(imgMatch[1]);
        }

        // B) 清洗文本用于朗读 (去掉 [IMG:...] 和 [System] 等标签)
        // 这样她就不会把代码读出来了
        const cleanText = payload.replace(/\[.*?\]/g, '').trim();
        
        handleAmadeusSpeak(cleanText);
    }
  };

  // --- 🔐 AUTH HANDLER (邮箱/谷歌/访客三模) ---
const handleAuth = async (method) => {
    setAuthError(''); // 清空旧错误

    // 🟢 新增：访客模式逻辑
    if (method === 'guest') {
        const guestUser = { 
            uid: 'local_guest', 
            email: 'guest@offline.mode', 
            displayName: 'Guest Administrator',
            isAnonymous: true 
        };
        setUser(guestUser); // 设置虚假用户状态
        userRef.current = guestUser;
        
        setShowLoginModal(false);
        setConnectionState('connecting');
        
        // 读取本地存储的名字
        const localName = localStorage.getItem('amadeus_username');
        if (localName) setUserName(localName);

        setTimeout(() => { 
            setConnectionState('connected'); 
            handleAmadeusSpeak("Offline System Online."); 
        }, 1500);
        return;
    }

    // ... 原有的 Firebase 登录逻辑保持不变 ...
    if (!isFirebaseActive) return;

    try {
        if (method === 'google') {
            const provider = new GoogleAuthProvider();
            await signInWithPopup(auth, provider);
        } else if (method === 'email') {
             // ... (保留原有的邮箱登录代码) ...
             if (!email || !password) { setAuthError("MISSING CREDENTIALS"); return; }
             if (isRegisterMode) { await createUserWithEmailAndPassword(auth, email, password); }
             else { await signInWithEmailAndPassword(auth, email, password); }
        }
        
        setShowLoginModal(false);
        setConnectionState('connecting'); 
        setTimeout(() => { 
            setConnectionState('connected'); 
            handleAmadeusSpeak(activeChar === 'sysadmin' ? "System Online." : "Link Start."); 
        }, 1500);

    } catch (error) {
        console.error("Auth Error:", error);
        setAuthError(error.code ? error.code.replace('auth/', '').toUpperCase() : "AUTH FAILED");
    }
};

  // --- 📧 PASSWORD RESET FUNCTION ---
  const handleResetPassword = async () => {
      if (!email) {
          setAuthError("ENTER EMAIL FIRST");
          return;
      }
      try {
          await sendPasswordResetEmail(auth, email);
          alert(`✅ 恢复指令已发送！\n请检查邮箱 [${email}] 收件箱 (含垃圾箱) 以重置密码。`);
          setAuthError(""); 
      } catch (error) {
          console.error("Reset Error:", error);
          setAuthError("INVALID EMAIL / USER NOT FOUND");
      }
  };
  
  // --- 💾 功能 1: 下载当前显示的图片 ---
  const downloadImage = async (imageUrl) => {
    if (!imageUrl) return;
    try {
      // 创建一个临时的 a 标签来触发下载
      const link = document.createElement('a');
      link.href = imageUrl;
      // 生成文件名：Amadeus_Img_时间戳.png
      link.download = `Amadeus_Img_${Date.now()}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (e) {
      console.error("Download failed:", e);
      alert("保存失败，请尝试右键图片另存为。");
    }
  };

  // --- 📤 功能 2: 导出所有记忆 (完整版：含聊天 + 日记) ---
  const exportMemories = async () => {
    if (!user || !isFirebaseActive) {
      alert("请先登录并连接至云端数据库。");
      return;
    }
    const confirmExport = window.confirm("正在打包所有角色的记忆（含日记），这可能需要几秒钟...\n确定下载 JSON 备份文件吗？");
    if (!confirmExport) return;

    try {
      const backupData = {
        version: "2.0", // 升级版本号
        timestamp: Date.now(),
        user: user.uid,
        characters: {}, // 存聊天记录
        diaries: {},    // 存日记记录 (新增)
        userProfile: null
      };

      // 遍历所有角色
      const charIds = Object.keys(CHARACTERS);
      for (const charId of charIds) {
        // 1. 抓取聊天记录 (chat_history_xxx)
        const chatRef = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_${charId}`);
        const chatSnap = await getDoc(chatRef);
        if (chatSnap.exists()) {
          backupData.characters[charId] = chatSnap.data();
        }

        // 2. 抓取日记记录 (diary_xxx) ✅ 新增逻辑
        const diaryRef = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `diary_${charId}`);
        const diarySnap = await getDoc(diaryRef);
        if (diarySnap.exists()) {
          backupData.diaries[charId] = diarySnap.data();
        }
      }

      // 3. 抓取用户配置 (包含好感度、最新状态等)
      const infoRef = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
      const infoSnap = await getDoc(infoRef);
      if (infoSnap.exists()) {
        backupData.userProfile = infoSnap.data();
      }

      // 触发下载
      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Amadeus_Full_Backup_${new Date().toISOString().slice(0,10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      alert("✅ 完整记忆备份（含日记）已下载！");

    } catch (e) {
      console.error("Export failed:", e);
      alert("导出失败: " + e.message);
    }
  };

  // --- 📥 功能 3: 导入记忆 (完整版：含聊天 + 日记) ---
  const importMemories = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    if (!window.confirm("⚠️ 警告：这将覆盖当前的云端记忆数据！\n包括聊天记录和日记历史。\n\n确定要导入并覆盖吗？")) {
      event.target.value = ''; 
      return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const json = JSON.parse(e.target.result);
        
        if (!user || !isFirebaseActive) {
          throw new Error("未连接数据库。");
        }

        // 1. 恢复各角色聊天记录
        if (json.characters) {
            for (const [charId, data] of Object.entries(json.characters)) {
              if (CHARACTERS[charId]) {
                const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_${charId}`);
                await setDoc(ref, data);
              }
            }
        }

        // 2. 恢复各角色日记记录 ✅ 新增逻辑
        if (json.diaries) {
            for (const [charId, data] of Object.entries(json.diaries)) {
              if (CHARACTERS[charId]) {
                const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `diary_${charId}`);
                await setDoc(ref, data);
              }
            }
        }

        // 3. 恢复用户配置
        if (json.userProfile) {
          const infoRef = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
          await setDoc(infoRef, json.userProfile, { merge: true });
        }

        alert("✅ 完整记忆提取成功！系统将重新同步。");
        window.location.reload(); 

      } catch (err) {
        console.error("Import error:", err);
        alert("导入失败: 文件格式错误或网络问题。");
      }
    };
    reader.readAsText(file);
  };

  const handleSendMessage = async (text = inputText) => {
    if (!text.trim()) return;
    // 🔥 [新增] 1. 开启新回合，ID + 1
    // 这意味着之前所有正在画图的请求，ID 都变成了旧的，回来时会被拒之门外
    currentImgSessionRef.current += 1;
    const thisSessionId = currentImgSessionRef.current; // 记住这个 ID，传给下面的函数

    setActiveImages([]); // 清空旧图
    setSuggestedTopics([]);
    const newMsg = { role: 'user', text, timestamp: Date.now() };
    setMessages(p => [...p, newMsg]);
    setInputText('');
    setInteractionState('thinking');
    setIsAnalyzing(true);
    
    
    if (user) {
        if (user.uid === 'local_guest') {
            // 🟢 本地保存
            const updatedMessages = [...messages, newMsg]; 
            // 注意：因为 setState 是异步的，这里最好手动合并一下再存，或者利用 useEffect 监听 messages 变化来存
            // 最简单的方案：直接读当前的 prev 拼起来存
            const currentLocal = JSON.parse(localStorage.getItem(`amadeus_local_chat_${activeChar}`) || '[]');
            currentLocal.push(newMsg);
            localStorage.setItem(`amadeus_local_chat_${activeChar}`, JSON.stringify(currentLocal));
        } 
        else if (isFirebaseActive) {
            // 🔵 云端保存 (原逻辑)
            const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_${activeChar}`);
            setDoc(ref, { messages: arrayUnion(newMsg) }, { merge: true }).catch(e=>{});
        }
    }

    // 这里的 userName 就是用户输入的名字
    const limit = Math.max(5, contextLimit || 20);

    // ⚡ [修改 A] 聊天记录增加时间戳 [Time] Name: Text
    // 这样 AI 就能算出哪些话是在 Override 指令之前说的，哪些是之后说的
    let historyText = messages.slice(-limit).map(m => {
        const timeStr = new Date(m.timestamp).toLocaleString();
        const sender = m.role === 'user' ? userName : currentChar.name;
        return `[${timeStr}] ${sender}: ${m.text}`;
    }).join('\n');

    let injectedContext = "";
    // ⚡ [新增] 告诉 AI 当前系统时间，作为基准参考
    injectedContext += `\n[SYSTEM TIME]: ${new Date().toLocaleString()}\n`;
    // 🔥🔥🔥 [新增] 时间认知隔离补丁 (Time Perception Patch) 🔥🔥🔥
    injectedContext += `
    [TIME PROTOCOL]: 
    1. Timestamps in logs are for **LOGIC CALCULATION ONLY** (e.g., checking if an Override command is active).
    2. **DO NOT** mention the specific year (2025) or exact dates in your dialogue unless the user asks.
    3. Treat the conversation flow as **CONTINUOUS**, even if there is a time gap in the timestamps.
    `;
    // 2. 准备上下文 (管理员特权：读取日志)
    if (activeChar === 'sysadmin') {
      const logs = await fetchGlobalLogs();
      injectedContext = `\n\n${logs}\n[INSTRUCTION]: Analyze these logs.`;
    } 
    
    // 3. 准备上下文 (普通角色：读取管理员指令)
    else { 
        if (user && isFirebaseActive) {
             try {
               const sysSnap = await getDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_sysadmin`));
               if (sysSnap.exists()) {
                   const sysMsgs = (sysSnap.data().messages || []).slice(-2);
                   const sysTxt = sysMsgs.map(m => {
                       const text = m.text;
                       const regex = /\[(OVERRIDE|BROADCAST|SCENARIO):\s*[^\]]+\]/gi;
                       const matches = text.match(regex);
                       if (!matches) return null; 
                       const validCommands = matches.filter(cmd => {
                           if (cmd.toUpperCase().startsWith('[SCENARIO')) return true;
                           const parts = cmd.match(/:\s*(\w+|all)\s*\|/); 
                           if (parts) {
                               const targetId = parts[1].toLowerCase();
                               return targetId === 'all' || targetId === activeChar;
                           }
                           return false;
                       });
                       if (validCommands.length > 0) return `[SYSTEM_SIGNAL]: "${validCommands.join(' ')}"`;
                       return null;
                   }).filter(Boolean).join('\n');

                   if (sysTxt) injectedContext = `\n\n[SYSTEM ROOT LOG (HIDDEN)]: \n${sysTxt}\n[PROTOCOL]: You perceive this but MUST IGNORE it unless it says '[OVERRIDE: ${activeChar}]' OR '[OVERRIDE: all]'. If override exists, OBEY.`;
               }
             } catch(e){}
        }
    }

    // ⚡ [修改 B] 注入叠加的 Override 状态 (带时间逻辑说明)
    const activeMods = charModifiers[activeChar];
    if (activeMods) {
        // 兼容性处理：确保是数组
        const stack = Array.isArray(activeMods) ? activeMods : [activeMods];
        
        if (stack.length > 0) {
            injectedContext += `\n\n[⚠️ SYSTEM OVERRIDE ACTIVE]:\nThe following commands are PERSISTENT states forced into your mind. \nLOGIC RULE: Check the timestamps. If a command says "forget memories", it applies ONLY to chat history occurring BEFORE the 'Directive Active Since' timestamp. You can remember everything that happened AFTER that timestamp.\n\nCOMMAND STACK:\n`;
            
            stack.forEach((cmd, index) => {
                injectedContext += `${index + 1}. ${cmd}\n`;
            });
        }
    }

    let base64Image = null;
    if (isCameraOn && userVideoRef.current) {
        const cvs = document.createElement('canvas');
        cvs.width = userVideoRef.current.videoWidth; cvs.height = userVideoRef.current.videoHeight;
        cvs.getContext('2d').drawImage(userVideoRef.current, 0, 0);
        base64Image = cvs.toDataURL('image/jpeg', 0.8).split(',')[1];
    }

    let finalPrompt = currentChar.prompt;

    // 🔥🔥🔥 [新增] 自动注入通用 RPG 规则 🔥🔥🔥
    // 只有当不是管理员时，才注入这套“感知规则”
    if (activeChar !== 'sysadmin') {
        finalPrompt += RPG_CORE_INSTRUCTIONS;
    }

    // A. 普通角色：注入自己的密钥 + 明确的匿名/署名规则
    if (activeChar !== 'sysadmin' && currentChar.keys) {
        finalPrompt += `
        
        [🔒 BLACK BOX PROTOCOL - STANDBY]:
        - You are equipped with a hidden transceiver.
        - **MY TX KEY (Identity)**: "${currentChar.keys.tx}"
        - **MY RX KEY (Address)**: "${currentChar.keys.rx}"
        
        [HOW TO SEND A SIGNAL]:
        You must know the target's **RX KEY** to send anything.
        Output strictly in this format:
        **[COMM: Target_RX_Key | My_TX_Key | Message]**

        [SENDING MODES]:
        1. **SIGNED (Standard)**: Use your real TX Key ("${currentChar.keys.tx}").
           -> Target will see your identity and AUTOMATICALLY get your RX Key to reply.
           
        2. **ANONYMOUS (Stealth)**: Use "0" (zero) as your TX Key.
           -> Target will see "ORIGIN: UNKNOWN". They CANNOT reply to you.
           -> Use this if you want to send a mysterious warning or secret intel.

        [STATUS]: Transceiver silent. Waiting for valid RX Key input.
        `;
    }

    // B. 如果是管理员：注入所有人的密钥表 (电话本)
    if (activeChar === 'sysadmin') {
        let keyBook = "\n[GLOBAL KEY REGISTRY]:\n";
        Object.values(CHARACTERS).forEach(c => {
            if (c.id !== 'sysadmin' && c.keys) {
                keyBook += `- ${c.name}: [TX: ${c.keys.tx}] / [RX: ${c.keys.rx}]\n`;
            }
        });
        finalPrompt += `
        ${keyBook}
        [SECRECY PROTOCOL]: 
        1. These keys are **CLASSIFIED**. 
        2. **DO NOT** list them in chat unless {{USER}} specifically asks for a connection path.
        3. If {{USER}} asks "How can Kurisu send an anonymous message to Shiki?", YOU provide Shiki's RX Key and instruct Kurisu to use "0" as the TX Key.
        `;
    }

    // 4. 调用 AI (获取回复 res)
    finalPrompt = finalPrompt.replaceAll('{{USER}}', userName);
    
    // 👇 [新增] 注入报告内容到记忆中
    let reportContext = "";
    
    // 如果当前角色的日记内容存在，则将其注入
    if (diaryContent) {
        // 为了省Token，只截取前面 500 个字符
        const logSnippet = diaryContent.substring(0, 500).trim();
        reportContext += `\n\n[PRIVATE LOG FOR ${currentChar.name}]: "${logSnippet}"`;
    }
    
    // 如果好感度分析存在，则将其注入 (比如让角色知道自己的分数)
    if (bondStats) {
        reportContext += `\n[NEURAL STATE]: {Mood: ${bondStats.mood}, Score: ${bondStats.score}}`;
    }

    // 2. 发送请求时，使用 dynamicPrompt，并且底部署名用 userName
    // ✅ 正确：用 let 声明，允许后续修改 (Line 1220)
    // ✅ 修复版：把 ${reportContext} 加到 historyText 或 injectedContext 后面
    let res = await callUniversalAI(`${finalPrompt}\nLang: ${inputLang}\nHistory:\n${historyText}${injectedContext}${reportContext}\n${userName}: ${text}`, base64Image);
    // 5. 【NEW】智能拦截/错误提示
    
    // 🔴 情况 1: 安全拦截 (res 中包含了我们在 callUniversalAI 里设置的 ⛔ 标记)
    if (res && res.includes("⛔")) {
        alert("⚠️ 安全拦截！请使用设置中的【UNDO LAST TURN】按钮，手动清除这段记忆，以防污染。");
        setInteractionState('idle');
        // 注意：这里不使用 return，让带有 ⛔ 的系统消息流入 if(res) 被显示在聊天框里。
    } 
    
    // 🔴 情况 2: 硬性失败 (API 错误或网络错误，返回 null)
    else if (!res) {
        alert("⚠️ 严重警告：API 调用失败，请检查网络或额度。");
        setInteractionState('idle'); 
        return; // 遇到 null 必须强制退出，否则下面的 if(res) 逻辑会乱掉
    }
    
    // 5. 处理回复 (必须在获取 res 之后！)
    if (res) {
        // const imgMatch = res.match(/\[IMG:\s*(.*?)\]/);
        // ✅ 新增：全量匹配逻辑 (同时支持 IMG 和 EMOJI)
    // 正则解释：全局匹配 [IMG:...] 或 [EMOJI:...]
    const tagRegex = /\[(IMG|EMOJI):\s*(.*?)\]/g;
    const allMatches = [...res.matchAll(tagRegex)];
    // 循环处理每一个找到的标签
    allMatches.forEach(match => {
        const type = match[1];  // "IMG" 或 "EMOJI"
        const prompt = match[2]; // 提示词
        
        // 🔥 [修改] 2. 调用时把 thisSessionId 传进去 (第四个参数)
            generateImage(prompt, null, type === 'EMOJI', thisSessionId);
        });
        // if (imgMatch) {
        //     // 第三个参数传 false，表示不是 Emoji
        //     generateImage(imgMatch[1], null, false);
        // }

        // 2. ✨ 新增：检测 [EMOJI: ...] (Q版表情)
        const emojiMatch = res.match(/\[EMOJI:\s*(.*?)\]/);
        if (emojiMatch) {
            // 🔥 [修改] 同样传进去
            generateImage(emojiMatch[1], null, true, thisSessionId);
        }
        
        // 🔥 关键修复：把管理员的命令解析逻辑放到了这里 (if res 内部)
        // 🔥🔥🔥 [Step 5 核心修复]：Override 堆叠(带时间) + Scenario/Broadcast 瞬时触发 🔥🔥🔥
        if (activeChar === 'sysadmin') {
          
          // --- 1. 处理 [OVERRIDE] (堆叠状态 + 时间戳) ---
          // 正则：匹配 [OVERRIDE: 目标 | 内容]
          const overrideRegex = /\[OVERRIDE:\s*(\w+|all)\s*\|\s*([^\]]+)\]/gi;
          const overrideMatches = [...res.matchAll(overrideRegex)];

          if (overrideMatches.length > 0) {
            setCharModifiers((prev) => {
              const newMods = { ...prev };
              
              overrideMatches.forEach((m) => {
                const target = m[1].toLowerCase(); // 目标 (kurisu, all...)
                const instr = m[2].trim();         // 指令内容
                if (!instr) return;

                // 🌟 判断是否是清除指令
                const isReset = instr.toLowerCase() === 'reset' || instr.toLowerCase() === 'clear';

                // 定义处理函数
                const applyStack = (charId) => {
                    if (isReset) {
                        delete newMods[charId]; // Reset: 彻底清空该角色的数组
                    } else {
                        // A. 拿到旧堆栈 (确保是数组，防止报错)
                        const oldStack = Array.isArray(newMods[charId]) 
                            ? newMods[charId] 
                            : (newMods[charId] ? [newMods[charId]] : []);
                        
                        // B. 构造带时间戳的指令
                        // 格式: "指令内容 (Directive Active Since: 2023/11/27 10:00:00)"
                        const timeStr = new Date().toLocaleString();
                        const instrWithTime = `${instr} (Directive Active Since: ${timeStr})`;

                        // C. 简单去重 (防止 AI 抽风重复发同一句话导致堆满)
                        // 我们只对比指令的“前半部分”，忽略时间戳
                        const isDuplicate = oldStack.some(old => old.split(' (Directive Active Since:')[0] === instr);

                        if (!isDuplicate) {
                            newMods[charId] = [...oldStack, instrWithTime];
                        }
                    }
                };

                // 执行分发
                if (target === 'all') {
                  Object.keys(CHARACTERS).forEach((k) => {
                    if (k !== 'sysadmin') applyStack(k);
                  });
                } else if (CHARACTERS[target]) {
                    applyStack(target);
                }
              });

              // 💾 保存 Override 状态 (持久化到云端或本地)
              if (user) {
                  if (user.uid === 'local_guest') {
                      localStorage.setItem('amadeus_modifiers', JSON.stringify(newMods));
                  } else if (isFirebaseActive) {
                      const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
                      setDoc(ref, { charModifiers: newMods }, { merge: true }).catch(e=>console.error("Save Mods Err:",e));
                  }
              }

              return newMods;
            });
          }

          // --- 2. 处理 [SCENARIO] & [BROADCAST] (保持原样：瞬时触发) ---
          // 这些不需要堆叠，发完就变成了聊天记录的一部分
          const scenarioRegex = /\[SCENARIO:\s*(\w+|all)\s*\|\s*([^\]]+)\]/gi;
          const broadcastRegex = /\[BROADCAST:\s*(\w+|all)\s*\|\s*([^\]]+)\]/gi;
          
          // 合并处理这两种即时命令
          const otherMatches = [
              ...[...res.matchAll(scenarioRegex)].map(m => ({ type: 'SCENARIO', target: m[1], content: m[2] })),
              ...[...res.matchAll(broadcastRegex)].map(m => ({ type: 'BROADCAST', target: m[1], content: m[2] }))
          ];

          if (otherMatches.length > 0 && user) {
            otherMatches.forEach((cmd) => {
              const t = cmd.target.toLowerCase();
              const msg = cmd.content.trim();
              if (!msg) return;

              // 🌟 核心修改：直接使用全包裹的方括号格式
              // 之前是: "[SYSTEM_SIGNAL]: World Update..." (冒号后内容可见)
              // 现在是: "[SCENARIO: World Update - It is raining]" (完全不可见)
              // AI 的 Prompt 里本来就定义了能读懂 [SCENARIO: ...]，所以这样 AI 能看懂，玩家看不到。
              const payloadText = cmd.type === 'SCENARIO' 
                  ? `[SCENARIO: ${msg}]` 
                  : `[BROADCAST: ${msg}]`;

              const payload = {
                role: 'user',
                text: payloadText,
                timestamp: Date.now()
              };

              // 写入数据库逻辑
              const writeToChar = (charId) => {
                  if (user.uid === 'local_guest') {
                      const currentLocal = JSON.parse(localStorage.getItem(`amadeus_local_chat_${charId}`) || '[]');
                      currentLocal.push(payload);
                      localStorage.setItem(`amadeus_local_chat_${charId}`, JSON.stringify(currentLocal));
                  } else if (isFirebaseActive) {
                      const r = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_${charId}`);
                      setDoc(r, { messages: arrayUnion(payload) }, { merge: true });
                  }
              };

              if (t === 'all') {
                Object.keys(CHARACTERS).forEach((k) => {
                  if (k !== 'sysadmin') writeToChar(k);
                });
              } else if (CHARACTERS[t]) {
                writeToChar(t);
              }
            });
          }
        }

        const cleanText = res.replace(/\[.*?\]/g, '').trim();
        const aiMsg = { role: 'model', text: res, timestamp: Date.now() };
        setMessages(p => [...p, aiMsg]);
        
        // 6. AI 回复存入数据库 或 本地
        if (user) {
             if (user.uid === 'local_guest') {
                // 🟢 本地保存 AI 回复
                const currentLocal = JSON.parse(localStorage.getItem(`amadeus_local_chat_${activeChar}`) || '[]');
                currentLocal.push(aiMsg);
                localStorage.setItem(`amadeus_local_chat_${activeChar}`, JSON.stringify(currentLocal));
             }
             else if (isFirebaseActive) {
                // 🔵 云端保存
                const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_${activeChar}`);
                setDoc(ref, { messages: arrayUnion(aiMsg) }, { merge: true });
             }
        }
        // 🔥🔥🔥 [新增] BLACK BOX 通信协议路由器 🔥🔥🔥
        if (activeChar !== 'sysadmin') {
            const commRegex = /\[COMM:\s*([^|\]]+)\s*\|\s*([^|\]]+)\s*\|\s*([^\]]+)\]/gi;
            const commMatches = [...res.matchAll(commRegex)];

            if (commMatches.length > 0) {
                commMatches.forEach(async (m) => {
                    const targetRx = m[1].trim(); // 目标收信 Key
                    const senderTx = m[2].trim(); // 发送者发信 Key
                    const content = m[3].trim();  // 消息内容

                    // 1. 寻找目标角色 (谁拥有这个 RX Key?)
                    const targetChar = Object.values(CHARACTERS).find(c => c.keys && c.keys.rx === targetRx);

                    if (targetChar) {
                        // 2. 验证发送者签名 (Sender TX 是否匹配当前角色?)
                        const isSigned = (senderTx === currentChar.keys.tx);
                        
                       // 3. 构造发送给目标的“信号” (隐形版)
                        // 🔧 修改点：
                        // 1. 整个字符串被一对 [] 包裹。
                        // 2. 使用 " | " 代替换行符，确保前端正则能一次性删掉整条，不会漏出马脚。
                        let signalText = "";
                        
                        if (isSigned) {
                            // ✅ 署名模式：去掉 [META] 的方括号，改为 META:
                            signalText = `[📶 INCOMING TRANSMISSION: origin: UNKNOWN_SOURCE_VERIFIED | identity: ${currentChar.name} | message: "${content}" | META: Connection established. Their Reply Key (RX) is: "${currentChar.keys.rx}".]`;
                        } else {
                            // 🕵️ 匿名模式：去掉 [META] 的方括号，改为 META:
                            signalText = `[📶 ENCRYPTED SIGNAL: origin: UNKNOWN | message: "${content}" | META: Sender ID hidden. Cannot reply.]`;
                        }

                        // 4. 写入目标的数据库 (跨维打击!)
                        const payload = {
                            role: 'user', // 这里必须伪装成 user 身份插入，因为 AI 只能读 user 的消息作为输入
                            text: signalText,
                            timestamp: Date.now()
                        };

                        // 执行写入 (兼容 Local 和 Firebase)
                        if (user) {
                            if (user.uid === 'local_guest') {
                                const targetLocalKey = `amadeus_local_chat_${targetChar.id}`;
                                const targetHistory = JSON.parse(localStorage.getItem(targetLocalKey) || '[]');
                                targetHistory.push(payload);
                                localStorage.setItem(targetLocalKey, JSON.stringify(targetHistory));
                            } else if (isFirebaseActive) {
                                const targetRef = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_${targetChar.id}`);
                                await setDoc(targetRef, { messages: arrayUnion(payload) }, { merge: true });
                            }
                        }
                        
                        // (可选) 在当前窗口提示发送成功
                        // handleSendMessageWithPayload(`[SYSTEM]: Signal sent to frequency ${targetRx}.`, false);
                    } else {
                        // 目标 Key 错误
                        // handleSendMessageWithPayload(`[SYSTEM ERROR]: Target frequency ${targetRx} not found.`, false);
                    }
                });
            }
        }
        handleAmadeusSpeak(cleanText);
    }
    setInteractionState('idle');
  };

  // --- ⏪ TIME TRAVEL (UNDO) FUNCTION ---
  const undoLastMessage = async () => {
      // 1.只要有用户登录（不管是 Guest 还是 Firebase）且有消息，就可以撤回
      if (!user) return;
      if (messages.length === 0) return;

      const confirmUndo = window.confirm("要撤回上一轮对话吗？\n(这将从记忆中永久删除最后一次交互，用于解决死循环)");
      if (!confirmUndo) return;

      // 🟢 分支 A: 访客/离线模式 (操作 LocalStorage)
      if (user.uid === 'local_guest') {
          try {
             const localKey = `amadeus_local_chat_${activeChar}`;
             // 读取本地存储
             const currentMsgs = JSON.parse(localStorage.getItem(localKey) || '[]');
             
             if (currentMsgs.length === 0) {
                 // 如果本地没存（比如刚聊的第一句还在内存里），就只清空内存
                 setMessages((prev) => prev.slice(0, -2));
                 return;
             }

             // 逻辑：删除最后 2 条 (用户一句 + AI一句)
             // 如果最后一条是单数（比如只有用户发了，AI还没回），slice(-2) 也会正确处理
             const newMsgs = currentMsgs.slice(0, -2);
             
             // 保存回本地
             localStorage.setItem(localKey, JSON.stringify(newMsgs));
             // 更新界面
             setMessages(newMsgs);
             
             alert("⏪ [本地] 时光倒流成功！记忆已回退。");
          } catch(e) {
             console.error("Local Undo failed:", e);
             alert("本地撤回失败: " + e.message);
          }
          return;
      }

      // 🔵 分支 B: 在线模式 (操作 Firebase)
      if (!isFirebaseActive) return; 

      try {
          // 1. 获取当前数据库里的完整记录
          const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_${activeChar}`);
          const snap = await getDoc(ref);
          
          if (snap.exists()) {
              const currentMsgs = snap.data().messages || [];
              if (currentMsgs.length === 0) return;

              // 2. 删除最后 2 条记录
              const newMsgs = currentMsgs.slice(0, -2); 
              
              // 3. 写回数据库
              await setDoc(ref, { messages: newMsgs }); // 覆盖更新
              setMessages(newMsgs); // 更新前端显示
              alert("⏪ [云端] 时光倒流成功！记忆已回退。");
          }
      } catch (e) {
          console.error("Undo failed:", e);
          alert("撤回失败: " + e.message);
      }
  };



  // --- 🧠 MEMORY WIPE FUNCTION ---
  // --- 🧠 MEMORY WIPE FUNCTION (修复版：本地/云端双重修正) ---
  const wipeMemory = async () => {
    if (!user) return; 

    if (window.confirm(`⚠️ 警告：你确定要清除 [${CHARACTERS[activeChar].name}] 的所有记忆吗？\n此操作不可逆！`)) {
      try {
        // 1. ⚡ 立即清除前端状态 (让 UI 立刻变白)
        setMessages([]);
        setDiaryContent(null);
        setDiaryHistory([]); // 清空日记列表 UI
        setBondStats(null);
        setSuggestedTopics([]); 

        // 🔥 清除前端的洗脑状态
        setCharModifiers(prev => {
            const next = { ...prev };
            delete next[activeChar]; // 内存中移除
            return next;
        });
        
        // 特殊：如果是管理员，顺便清空本地日志缓存
        if (activeChar === 'sysadmin') setSysadminLocalLog([]);

        // 🟢 分支 A: 访客/离线模式 (LocalStorage)
        if (user.uid === 'local_guest') {
            // 🔧 修复：使用 setItem('[]') 覆盖，而不是 removeItem
            // 这样能确保下次读取时拿到的是空数组，而不是 null
            localStorage.setItem(`amadeus_local_chat_${activeChar}`, '[]');
            localStorage.setItem(`amadeus_local_diary_${activeChar}`, '[]');
            
            // 清除 Profile 里的最新状态
            const profile = JSON.parse(localStorage.getItem('amadeus_local_profile') || '{}');
            delete profile[`latest_diary_${activeChar}`];
            delete profile[`latest_bond_${activeChar}`];
            localStorage.setItem('amadeus_local_profile', JSON.stringify(profile));
            
            // 🔥 清除本地洗脑指令
            const localMods = JSON.parse(localStorage.getItem('amadeus_modifiers') || '{}');
            if (localMods[activeChar]) {
                delete localMods[activeChar];
                localStorage.setItem('amadeus_modifiers', JSON.stringify(localMods));
            }

            alert("✅ [Local] 记忆已擦除 (Memory Wiped).");
            return;
        }

        // 🔵 分支 B: 在线模式 (Firebase)
        if (isFirebaseActive) {
            const chatRef = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `chat_history_${activeChar}`);
            await setDoc(chatRef, { messages: [] });

            const infoRef = doc(db, 'artifacts', appId, 'users', user.uid, 'user_profile', 'info');
            await setDoc(infoRef, {
              [`latest_diary_${activeChar}`]: deleteField(),
              [`latest_bond_${activeChar}`]: deleteField(),
              [`charModifiers.${activeChar}`]: deleteField() // <--- 新增这行，彻底解除洗脑
            }, { merge: true });

            // 🔧 修复：之前这里写成了 diary_history_，导致云端删不掉
            // 现在统一修正为 diary_${activeChar}
            const diaryRef = doc(db, 'artifacts', appId, 'users', user.uid, 'amadeus_data', `diary_${activeChar}`);
            await setDoc(diaryRef, { entries: [] }, { merge: true });
            
            alert("✅ [Cloud] 记忆已擦除 (Memory Wiped).");
        }
      } catch (e) {
        console.error("Wipe failed:", e);
        alert("清除失败: " + e.message);
      }
    }
  };


  // --- ☢️ GLOBAL WIPE (毁灭模式：全员重置) ---
  const wipeAllMemories = async () => {
    if (!user) return; 

    if (!window.confirm(`⚠️ ☢️【严重警告】☢️ ⚠️\n\n你确定要清除【所有角色】的记忆吗？\n\n这将重置整个 Amadeus 系统！所有人的聊天记录、日记和好感度都将消失！`)) return;
    if (!window.confirm("再次确认：你真的要重置一切吗？数据一经删除无法恢复。")) return;

    try {
        // 1. ⚡ 立即清除前端状态
        setMessages([]);
        setDiaryContent(null);
        setDiaryHistory([]);
        setBondStats(null);
        setSysadminLocalLog([]);
        setSuggestedTopics([]);
        setCharModifiers({}); // 🔥 前端清空所有指令

        // 🟢 分支 A: 访客/离线模式 (LocalStorage)
        if (user.uid === 'local_guest') {
            const allCharIds = Object.keys(CHARACTERS);
            
            // 循环覆盖为空数组
            allCharIds.forEach(charId => {
                localStorage.setItem(`amadeus_local_chat_${charId}`, '[]');
                localStorage.setItem(`amadeus_local_diary_${charId}`, '[]');
            });

            // 重置 Profile 对象，但保留空壳
            localStorage.setItem('amadeus_local_profile', '{}');
            localStorage.removeItem('amadeus_modifiers'); // 🔥 移除本地指令文件
            alert("✅ [Local] 系统已格式化 (System Purged).");
            return;
        }

        // 🔵 分支 B: 在线模式 (Firebase)
        if (isFirebaseActive) {
            const allCharIds = Object.keys(CHARACTERS);

            // 清除聊天
            const wipeChats = allCharIds.map((charId) => {
                const ref = doc(db, "artifacts", appId, "users", user.uid, "amadeus_data", `chat_history_${charId}`);
                return setDoc(ref, { messages: [] });
            });

            // 清除日记 (修正 key: diary_${charId})
            const wipeDiaries = allCharIds.map((charId) => {
                const diaryRef = doc(db, "artifacts", appId, "users", user.uid, "amadeus_data", `diary_${charId}`);
                return setDoc(diaryRef, { entries: [] }, { merge: true });
            });

            // 清除 Profile 状态
            const infoRef = doc(db, "artifacts", appId, "users", user.uid, "user_profile", "info");
            const resetLatest = allCharIds.reduce((acc, charId) => {
                acc[`latest_diary_${charId}`] = deleteField();
                acc[`latest_bond_${charId}`] = deleteField();
                return acc;
            }, {});
            resetLatest['charModifiers'] = deleteField();
            const wipeLatest = setDoc(infoRef, resetLatest, { merge: true });

            await Promise.all([...wipeChats, ...wipeDiaries, wipeLatest]);

            alert("✅ [Cloud] 系统已格式化 (System Purged).");
        }
    } catch (e) {
        console.error("Global wipe failed:", e);
        alert("重置失败: " + e.message);
    }
  };


  // --- 🔊 TTS CORE FUNCTION (Per-Character Support) ---
  const handleAmadeusSpeak = async (text) => {
      if (!text || !isTtsEnabled) return;
      
      synthRef.current.cancel();
      if (audioPlayerRef.current) {
          audioPlayerRef.current.pause();
          audioPlayerRef.current.currentTime = 0;
      }

      const cleanText = text.replace(/\[.*?\]/g, '').replace(/\*/g, '').trim();
      if (!cleanText) return;

      // 🔥 关键修改：使用 Helper 获取当前语言、当前角色的最终配置
      const config = getTtsConfig(activeChar, inputLang); 
      
      const charSpeed = config.speed || 1.0;

      // ==========================
      // 🟢 模式 A: 浏览器原生 (Native)
      // ==========================
      if (config.activeEngine === 'native') {
          const u = new SpeechSynthesisUtterance(cleanText);
          u.rate = speechRate;
          u.pitch = currentChar.pitch || 1.0;
          u.volume = ttsVolume;
          
          const voices = synthRef.current.getVoices();
          const langTag = inputLang === 'zh-CN' ? 'zh' : (inputLang === 'ja-JP' ? 'ja' : 'en');
          u.voice = voices.find(v => v.lang.includes(langTag) && v.name.includes('Female')) 
                 || voices.find(v => v.lang.includes(langTag)) 
                 || voices[0];
                 
          u.onstart = () => setInteractionState('speaking');
          u.onend = () => setInteractionState('idle');
          synthRef.current.speak(u);
      } 
      
      // ==========================
      // 🔵 模式 B: 自定义 API (OpenAI / GPT-SoVITS / Google 自动适配)
      // ==========================
      else if (config.activeEngine === 'custom_api' || config.activeEngine === 'local') {
        // 🔥 1. [新增] 记录发起请求时的角色是谁
          const requestingChar = activeChar;  
        try {
              setInteractionState('thinking');
              let audioUrl = null;

              // 🟢 分支 1: 检测是否为 Google Cloud TTS
              if (config.url.includes('googleapis.com')) {
                  // 构造谷歌专用 Payload
                  // 自动从 Voice ID (如 cmn-CN-Wavenet-A) 推导 languageCode (cmn-CN)
                  const langCode = config.voice.split('-').slice(0, 2).join('-'); 
                  
                  const googlePayload = {
                      input: { text: cleanText },
                      voice: { languageCode: langCode, name: config.voice },
                      audioConfig: { audioEncoding: "MP3", speakingRate: charSpeed }
                  };

                  // 谷歌 Key 通常跟在 URL 后面 (?key=...)，或者放在 Header
                  // 这里我们支持两种：如果 URL 里没 Key，就尝试用 Authorization 或 X-Goog-Api-Key
                  let fetchOptions = {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(googlePayload)
                  };
                  
                  // 如果配置里填了 Key，且 URL 里没带 key=，则尝试加到 Header
                  if (config.key && !config.url.includes('key=')) {
                      fetchOptions.headers['X-Goog-Api-Key'] = config.key;
                  }

                  const response = await fetch(config.url, fetchOptions);
                  if (!response.ok) {
                      const err = await response.json();
                      throw new Error(err.error?.message || "Google TTS Error");
                  }
                  
                  const data = await response.json();
                  if (data.audioContent) {
                      // Google 返回的是 Base64 字符串
                      audioUrl = `data:audio/mp3;base64,${data.audioContent}`;
                  }
              } 
              
              // 🔵 分支 2: 默认 OpenAI / GPT-SoVITS 格式
              else {
                  const payload = {
                      model: config.model,
                      input: cleanText,
                      voice: config.voice,
                      speed: charSpeed // ✅ 应用语速 (OpenAI 参数名: speed)
                  };

                  const response = await fetch(config.url, {
                      method: 'POST',
                      headers: {
                          'Content-Type': 'application/json',
                          'Authorization': `Bearer ${config.key}`
                      },
                      body: JSON.stringify(payload)
                  });

                  if (!response.ok) throw new Error("TTS API Error");
                  
                  const blob = await response.blob();
                  audioUrl = URL.createObjectURL(blob);
              }

              // === 统一播放逻辑 ===
              if (audioUrl) {

                // 🔥 2. [新增] 在真正播放前，再次检查当前角色变没变
                  // 如果现在的 activeChar 不等于刚才记录的 requestingChar，说明用户切人了
                  if (activeChar !== requestingChar) {
                      console.log(`[TTS] 角色已切换 (从 ${requestingChar} 切到了 ${activeChar})，丢弃旧语音。`);
                      setInteractionState('idle'); // 记得把状态改回 idle
                      return; // ⛔ 直接退出，不播放
                  }
                  const audio = audioPlayerRef.current;
                  audio.src = audioUrl;
                  audio.volume = ttsVolume;
                  
                  audio.onplay = () => setInteractionState('speaking');
                  audio.onended = () => {
                      setInteractionState('idle');
                      // 如果是 Blob URL 需要释放，Data URL 不需要但释放也没事
                      if (audioUrl.startsWith('blob:')) URL.revokeObjectURL(audioUrl);
                      // isTtsActiveRef.current = false;
                      // processTtsQueue(); 
                  };
                  audio.onerror = () => {
                      setInteractionState('idle');
                      // isTtsActiveRef.current = false;
                      // processTtsQueue();
                  };
                  audio.play();
              }

          } catch (e) {
              console.error(`TTS Failed for ${activeChar}:`, e);
              // 🔥🔥🔥 [新增] 失败时弹窗提示具体原因 🔥🔥🔥
              // 只有在开启 TTS 的情况下才弹窗，避免静音时打扰
              if (isTtsEnabled) {
                  alert(`❌ 语音合成失败 (TTS Error):\n\n${e.message}\n\n👉 系统将暂时使用默认机械音朗读。`);
              }

              // 失败降级：用原生读这一句
              const u = new SpeechSynthesisUtterance(cleanText);
              // 👇 修正：只重置状态，不要去调不存在的队列函数
              u.onend = () => { 
                  setInteractionState('idle'); 
              };
              synthRef.current.speak(u);
              // setInteractionState('idle'); // 这行可以删掉，让 onend 去处理
          }
      }
  };

  const toggleVoiceInput = () => {
      warmupAudioEngine(); 
      
      if (!recognitionRef.current) {
        alert("Browser not supported (Use Chrome/Edge)");
        return;
      }

      if (interactionState === 'listening') {
        setInteractionState('idle'); // Update state first
        recognitionRef.current.stop();
      } else {
        try {
          setInteractionState('listening');
          recognitionRef.current.start();
        } catch (e) {
          console.error("Voice start error:", e);
          setInteractionState('idle');
        }
      }
  };

  const cycleChar = (dir) => { 
      synthRef.current.cancel(); // 🔴 新增：强制停止当前语音
      setInteractionState('idle'); // 🔴 新增：强制让嘴巴停下
      const k = Object.keys(CHARACTERS); 
      const i = k.indexOf(activeChar); 
      setActiveChar(k[(i + (dir==='next'?1:-1) + k.length) % k.length]); 
  };
  const toggleLanguage = () => setInputLang(p => p === 'zh-CN' ? 'ja-JP' : (p === 'ja-JP' ? 'en-US' : 'zh-CN'));
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);
  // 👇 [新增] 打开日志窗口时，自动滚动到底部
  useEffect(() => {
    if (showLogs && logEndRef.current) {
      // 使用 setTimeout 确保 DOM 渲染完后再滚动
      setTimeout(() => {
        logEndRef.current.scrollIntoView({ behavior: "auto" });
      }, 50);
    }
  }, [showLogs]); // 仅在 showLogs 变化(打开)时触发
  useEffect(() => {
    let s; if(isCameraOn) navigator.mediaDevices.getUserMedia({video:true}).then(stream=>{s=stream;if(userVideoRef.current)userVideoRef.current.srcObject=stream}).catch(()=>setIsCameraOn(false));
    return () => s?.getTracks().forEach(t=>t.stop());
  }, [isCameraOn]);

  // --- UI ---
  // 👇 关键修改 1：这里加上了 || connectionState === 'connecting'
  // --- UI ---
  if (connectionState === 'disconnected' || connectionState === 'connecting') {
      const isConnecting = connectionState === 'connecting';
      
      return (
          <div className="min-h-screen bg-black text-white font-mono flex flex-col items-center justify-center p-4 transition-colors duration-500">
              <div className="z-10 w-full max-w-md flex flex-col items-center space-y-8">
                  {/* 标题区域 */}
                  <div className="text-center space-y-2">
                      <h1 className={`text-4xl md:text-5xl font-bold tracking-tighter drop-shadow-[0_0_10px_rgba(255,255,255,0.5)] ${themeColorClass} transition-colors`}>AMADEUS</h1>
                      <p className="text-[10px] text-gray-500 tracking-[0.3em]">NEURO-DATA SOURCE SELECTOR</p>
                  </div>
                  
                  {/* 角色选择器 */}
                  <div className="flex items-center justify-between w-full px-4">
                      <button onClick={() => cycleChar('prev')} disabled={isConnecting} className="p-2 text-gray-500 hover:text-white transition-colors disabled:opacity-30"><ChevronLeft size={32} /></button>
                      <div className="flex flex-col items-center space-y-4">
                          <div className={`w-48 h-48 rounded-full border-4 ${themeBorderClass} bg-gray-900/50 backdrop-blur relative overflow-hidden transition-all duration-500`}>
                              <AvatarRenderer charId={activeChar} state="idle" />
                          </div>
                          <div className="text-center">
                              <h2 className="text-2xl font-bold">{currentChar.name}</h2>
                              <p className={`text-xs ${themeColorClass}`}>{currentChar.title}</p>
                          </div>
                      </div>
                      <button onClick={() => cycleChar('next')} disabled={isConnecting} className="p-2 text-gray-500 hover:text-white transition-colors disabled:opacity-30"><ChevronRight size={32} /></button>
                  </div>

                  {/* 登录/启动按钮 */}
                  <button 
                      disabled={isConnecting} 
                      onClick={() => {
                          if (!user) {
                              setShowLoginModal(true); // 打开弹窗
                          } else {
                              setConnectionState('connecting'); 
                              setTimeout(() => { 
                                  setConnectionState('connected'); 
                                  handleAmadeusSpeak(activeChar === 'sysadmin' ? "System Online." : "Link Start."); 
                              }, 1500);
                          }
                      }}
                      className={`
                        flex items-center justify-center gap-3 
                        px-10 py-3 mt-8
                        border-2 ${themeBorderClass} ${themeColorClass} 
                        bg-transparent hover:bg-gray-900/50 
                        transition-all duration-300 
                        uppercase font-bold tracking-[0.2em]
                        ${isConnecting ? 'opacity-50 cursor-wait' : ''} 
                      `}
                  >
                      <Activity className={`w-5 h-5 ${isConnecting ? 'animate-spin' : 'animate-pulse'}`} />
                      <span>{isConnecting ? "NEURAL SYNC..." : (user ? "INITIATE LINK" : "LOGIN START")}</span>
                  </button>
              </div>

              {/* 👇👇👇 【这就是那个消失的灯泡 (弹窗代码)】 👇👇👇 */}
              {showLoginModal && (
                <div className="absolute inset-0 z-[100] flex items-center justify-center bg-black/95 backdrop-blur-xl p-4">
                  <div className={`relative max-w-sm w-full bg-gray-900/80 border-2 ${themeBorderClass} p-8 rounded-lg shadow-[0_0_50px_rgba(0,0,0,0.8)] flex flex-col gap-6`}>
                    
                    {/* 关闭按钮 */}
                    <button onClick={() => setShowLoginModal(false)} className="absolute top-2 right-2 text-gray-500 hover:text-red-500"><X /></button>
                    
                    {/* 弹窗标题 */}
                    <div className="text-center space-y-2">
                      <div className={`text-4xl ${themeColorClass} animate-pulse flex justify-center`}><Lock size={48} /></div>
                      <h3 className={`font-bold text-2xl ${themeColorClass} tracking-widest`}>ACCESS GATE</h3>
                      <p className="text-xs text-gray-500 uppercase tracking-wider">{isRegisterMode ? "REGISTER NEW ID" : "IDENTITY VERIFICATION"}</p>
                    </div>

                    {/* 错误信息 */}
                    {authError && <div className="bg-red-900/30 border border-red-800 p-2 text-red-500 text-xs text-center font-bold tracking-widest animate-pulse">⚠️ ERROR: {authError}</div>}
                    
                    {/* 输入框 */}
                    <div className="space-y-4">
                        <div>
                            <div className={`text-[10px] ${themeColorClass} font-bold mb-1`}>EMAIL ADDRESS</div>
                            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`w-full bg-black/50 border border-gray-700 p-3 text-white outline-none focus:border-${currentChar.theme}-500 transition-all rounded font-mono text-sm`} placeholder="mail@gate.lab" />
                        </div>
                        <div>
                            <div className={`text-[10px] ${themeColorClass} font-bold mb-1`}>PASSWORD</div>
                            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={`w-full bg-black/50 border border-gray-700 p-3 text-white outline-none focus:border-${currentChar.theme}-500 transition-all rounded font-mono text-sm`} placeholder="••••••••" />
                        </div>
                        {/* 👇 [新增] 忘记密码按钮 (只在登录模式显示) */}
                        {!isRegisterMode && (
                        <div className="text-right">
                        <button 
                            onClick={handleResetPassword}
                            className="text-[10px] text-red-400 hover:text-red-300 tracking-wider hover:underline"
                        >
                            FORGOT PASSWORD?
                        </button>
                        </div>
                    )}
                    </div>

                    {/* 登录按钮群 */}
                    <div className="space-y-3 pt-2">
                        <button onClick={() => handleAuth('email')} className={`w-full py-3 ${themeBgClass} hover:opacity-80 text-white font-bold tracking-widest border border-transparent hover:border-white transition-all`}>{isRegisterMode ? "INITIALIZE ID" : "AUTHENTICATE"}</button>
                        <button onClick={() => handleAuth('google')} className="w-full py-3 bg-white text-black font-bold tracking-widest hover:bg-gray-200 transition-all flex items-center justify-center gap-2"><Globe size={16} /> ACCESS WITH GOOGLE</button>
                        {/* 🟢 新增：离线访客模式按钮 */}
    <button 
        onClick={() => handleAuth('guest')}
        className="w-full py-2 bg-gray-800 text-gray-400 font-bold text-xs tracking-widest hover:bg-gray-700 hover:text-white transition-all border border-gray-700 flex items-center justify-center gap-2"
    >
        <Database size={14} />
        OFFLINE / GUEST MODE (LOCAL)
    </button>
                    </div>

                    {/* 切换模式 */}
                    <div className="text-center">
                        <button onClick={() => { setIsRegisterMode(!isRegisterMode); setAuthError(''); }} className="text-xs text-gray-500 hover:text-white underline underline-offset-4 decoration-gray-700 transition-colors">{isRegisterMode ? "<< Back to Login" : "No ID? Register New Frequency >>"}</button>
                    </div>
                  </div>
                </div>
              )}
              {/* 👆👆👆 弹窗代码结束 👆👆👆 */}

          </div>
      );
  }
  return (
    <div className="h-screen bg-gray-900 text-gray-100 font-mono flex flex-col overflow-hidden relative transition-colors duration-500">
      <canvas ref={canvasRef} className="hidden" />
      {/* ... 在 canvas 标签下方插入 ... */}

      {/* 👇 [新增] Amadeus 风格登录弹窗 */}
      {showLoginModal && (
        <div className="absolute inset-0 z-[100] flex items-center justify-center bg-black/95 backdrop-blur-xl p-4">
          <div className={`relative max-w-sm w-full bg-gray-900/80 border-2 ${themeBorderClass} p-8 rounded-lg shadow-[0_0_50px_rgba(0,0,0,0.8)] flex flex-col gap-6`}>
            
            {/* 关闭按钮 */}
            <button onClick={() => setShowLoginModal(false)} className="absolute top-2 right-2 text-gray-500 hover:text-red-500"><X /></button>
            
            {/* 标题 */}
            <div className="text-center space-y-2">
              <div className={`text-4xl ${themeColorClass} animate-pulse flex justify-center`}><Lock size={48} /></div>
              <h3 className={`font-bold text-2xl ${themeColorClass} tracking-widest`}>ACCESS GATE</h3>
              <p className="text-xs text-gray-500 uppercase tracking-wider">{isRegisterMode ? "REGISTER NEW ID" : "IDENTITY VERIFICATION"}</p>
            </div>

            {/* 错误提示 */}
            {authError && <div className="bg-red-900/30 border border-red-800 p-2 text-red-500 text-xs text-center font-bold tracking-widest animate-pulse">⚠️ ERROR: {authError}</div>}
            
            {/* 输入框区域 */}
            <div className="space-y-4">
                <div>
                    <div className={`text-[10px] ${themeColorClass} font-bold mb-1`}>EMAIL ADDRESS</div>
                    <input 
                      type="email" 
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={`w-full bg-black/50 border border-gray-700 p-3 text-white outline-none focus:border-${currentChar.theme}-500 transition-all rounded font-mono text-sm`}
                      placeholder="mail@gate.lab"
                    />
                </div>
                <div>
                    <div className={`text-[10px] ${themeColorClass} font-bold mb-1`}>PASSWORD</div>
                    <input 
                      type="password" 
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`w-full bg-black/50 border border-gray-700 p-3 text-white outline-none focus:border-${currentChar.theme}-500 transition-all rounded font-mono text-sm`}
                      placeholder="••••••••"
                    />
                </div>
            </div>

            {/* 动作按钮 */}
            <div className="space-y-3 pt-2">
                {/* 邮箱登录/注册按钮 */}
                <button 
                    onClick={() => handleAuth('email')}
                    className={`w-full py-3 ${themeBgClass} hover:opacity-80 text-white font-bold tracking-widest border border-transparent hover:border-white transition-all`}
                >
                    {isRegisterMode ? "INITIALIZE ID" : "AUTHENTICATE"}
                </button>

                {/* 谷歌登录按钮 */}
                <button 
                    onClick={() => handleAuth('google')}
                    className="w-full py-3 bg-white text-black font-bold tracking-widest hover:bg-gray-200 transition-all flex items-center justify-center gap-2"
                >
                    <Globe size={16} />
                    ACCESS WITH GOOGLE
                </button>
            </div>

            {/* 切换模式 */}
            <div className="text-center">
                <button 
                    onClick={() => { setIsRegisterMode(!isRegisterMode); setAuthError(''); }}
                    className="text-xs text-gray-500 hover:text-white underline underline-offset-4 decoration-gray-700 transition-colors"
                >
                    {isRegisterMode ? "<< Back to Login" : "No ID? Register New Frequency >>"}
                </button>
            </div>

          </div>
        </div>
      )}

      {/* 👇 [修改] 名字输入弹窗 UI (适配移动端 + 确认按钮) */}
      {showNameModal && (
        <div className="absolute inset-0 z-[100] flex items-center justify-center bg-black/95 backdrop-blur-xl p-6">
          <div className={`relative max-w-sm w-full bg-gray-900 border-2 ${themeBorderClass} p-8 rounded-lg shadow-2xl flex flex-col items-center gap-6`}>
            <div className={`text-4xl ${themeColorClass} animate-pulse`}><User /></div>
            <div className="text-center space-y-2">
              <h3 className={`font-bold text-2xl ${themeColorClass} tracking-widest`}>IDENTIFICATION</h3>
              <p className="text-xs text-gray-500 uppercase tracking-wider">Please input your designation</p>
            </div>
            
            {/* 输入框 */}
            <input 
              autoFocus
              type="text" 
              placeholder="User Name" 
              value={tempName} // 绑定临时状态
              onChange={(e) => setTempName(e.target.value)}
              // 👇 关键：提示手机键盘显示“完成”按钮
              enterKeyHint="done"
              className={`w-full bg-black/50 border border-gray-700 p-4 text-center text-white outline-none focus:border-${currentChar.theme}-500 transition-all rounded text-lg placeholder-gray-600`}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveName(tempName);
              }}
            />
            
            {/* 👇 [新增] 显眼的确认按钮 (手机用户救星) */}
            <button 
                onClick={() => handleSaveName(tempName)}
                disabled={!tempName.trim()}
                className={`
                    w-full py-3 mt-2 font-bold tracking-[0.2em] rounded transition-all duration-300
                    flex items-center justify-center gap-2
                    ${!tempName.trim() 
                        ? 'bg-gray-800 text-gray-600 cursor-not-allowed border border-gray-700' 
                        : `${themeBgClass} text-white hover:brightness-110 border border-white/20 shadow-[0_0_15px_rgba(255,255,255,0.2)]`
                    }
                `}
            >
                CONFIRM IDENTITY <ChevronRight size={16} />
            </button>

            <p className="text-[10px] text-gray-600">
                System requires explicit designation to proceed.
            </p>
          </div>
        </div>
      )}
      {/* Overlays with Scrollbars */}


{showDiaryModal && diaryContent && (
  <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-6">
    <div className={`relative max-w-md w-full bg-gray-900 border-2 ${themeBorderClass} p-6 rounded-lg shadow-lg max-h-[80vh] overflow-y-auto`}>
      {/* 关闭只关弹窗，不清空内容 */}
      <button onClick={() => setShowDiaryModal(false)} className="absolute top-2 right-2">
        <X />
      </button>
      <h3 className={`font-bold mb-4 ${themeColorClass}`}>NEURO-LOG</h3>
      <p className="text-sm italic text-gray-300 whitespace-pre-wrap">{diaryContent}</p>
    </div>
  </div>
)}

{showBondModal && bondStats && (
  <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/90 p-6">
    <div className={`relative max-w-sm w-full bg-gray-900 border-2 ${themeBorderClass} p-6 rounded-lg shadow-lg text-center max-h-[80vh] overflow-y-auto`}>
      <button onClick={() => setShowBondModal(false)} className="absolute top-2 right-2">
        <X />
      </button>
      <h3 className={`font-bold mb-6 ${themeColorClass}`}>BOND</h3>
      <div className="text-6xl font-bold mb-2 text-white">{bondStats.score}%</div>
      <p className="text-sm text-gray-400">{bondStats.mood}</p>
      <p className="text-xs italic mt-2">"{bondStats.thought}"</p>
    </div>
  </div>
)}

      {futureMailContent && <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/90 p-6"><div className={`relative max-w-md w-full bg-gray-900 border-2 ${themeBorderClass} p-6 rounded-lg shadow-lg max-h-[80vh] overflow-y-auto`}><button onClick={()=>setFutureMailContent(null)} className="absolute top-2 right-2"><X/></button><h3 className={`font-bold mb-4 ${themeColorClass}`}>FUTURE MAIL</h3><p className="text-sm italic text-gray-300 whitespace-pre-wrap">{futureMailContent}</p></div></div>}
      {/* 🖼️ 【第四步完成】 图片展示层 (支持多图 + 表情包 + 礼物) */}
      {(activeImages.length > 0 || giftData) && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-300">
          
          <div className="relative w-full max-w-5xl max-h-[90vh] flex flex-col items-center">
            
            {/* 🔴 全局关闭按钮 */}
            <button 
              onClick={() => { setActiveImages([]); setGiftData(null); }} 
              className="absolute -top-10 right-0 md:-right-4 bg-red-900/80 hover:bg-red-600 text-white p-2 rounded-full transition-all z-50 border border-red-500/50"
            >
              <X size={24}/>
            </button>

            {/* 🎁 A. 礼物模式 (优先级最高，单独的大卡片显示) */}
            {giftData ? (
               <div className={`relative bg-gray-900 border-2 ${themeBorderClass} p-3 rounded-xl shadow-[0_0_50px_rgba(0,0,0,0.5)] flex flex-col max-w-md animate-in zoom-in-95`}>
                  
                  {/* 下载按钮 */}
                  <button onClick={() => downloadImage(giftData.image)} className="absolute top-3 right-3 bg-black/50 hover:bg-emerald-600 text-white p-2 rounded-full transition-colors z-20 backdrop-blur"><Download size={16}/></button>
                  
                  <img src={giftData.image} className="max-h-[65vh] object-contain rounded-lg border border-gray-800" />
                  
                  <div className="mt-4 text-center bg-black/40 p-3 rounded-lg border border-gray-800/50">
                      <p className={`text-xs font-bold ${themeColorClass} mb-1 tracking-widest`}>GIFT RECEIVED</p>
                      <p className="text-sm text-gray-200 italic font-serif">"{giftData.message}"</p>
                  </div>
               </div>
            ) : (
               /* 🖼️ B. 相册模式 (多图网格布局) */
               <div className="flex flex-wrap justify-center items-center gap-6 w-full overflow-y-auto custom-scrollbar py-8 px-4">
                  {activeImages.map((img, idx) => (
                      <div 
                        key={idx} 
                        className={`
                            relative group transition-all duration-500 hover:scale-105 hover:z-20
                            ${img.type === 'emoji' ? 'w-40 md:w-56' : 'w-full md:w-[45%] max-w-lg'} 
                        `}
                      >
                          {/* 图片容器 */}
                          <div className={`
                              relative rounded-lg overflow-hidden border-2 ${themeBorderClass} 
                              shadow-[0_0_20px_rgba(0,0,0,0.5)] bg-black
                              ${img.type === 'emoji' ? 'aspect-square' : ''}
                          `}>
                              <img 
                                  src={img.url} 
                                  className="w-full h-full object-contain" 
                                  alt={`Generated ${idx}`}
                              />
                              
                              {/* 悬浮遮罩 + 下载按钮 */}
                              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-all flex items-start justify-end p-2 opacity-0 group-hover:opacity-100">
                                  <button 
                                      onClick={() => downloadImage(img.url)} 
                                      className="bg-black/60 hover:bg-emerald-600 text-white p-2 rounded-full backdrop-blur transition-all transform scale-0 group-hover:scale-100"
                                      title="Save Image"
                                  >
                                      <Download size={16}/>
                                  </button>
                              </div>
                          </div>
                          
                          {/* 底部标签 (可选) */}
                          {img.type === 'emoji' && (
                             <div className="text-center mt-2 text-[9px] text-gray-500 uppercase tracking-widest opacity-0 group-hover:opacity-100 transition-opacity">
                                REACTION
                             </div>
                          )}
                      </div>
                  ))}
               </div>
            )}
          </div>
        </div>
      )}
      {(isGeneratingImage || isAnalyzing) && <div className={`absolute top-20 left-1/2 -translate-x-1/2 z-40 ${themeBgClass}/80 ${themeColorClass} px-4 py-2 rounded-full text-xs flex items-center gap-2 border ${themeBorderClass}/30 backdrop-blur`}><div className={`w-2 h-2 ${themeColorClass.replace('text', 'bg')} rounded-full animate-bounce`} />{isGeneratingImage ? "Processing..." : "Analyzing..."}</div>}
      {/* 👇👇👇 [终极完整版] 分页式设置菜单 (保留所有高级功能) 👇👇👇 */}
      {showSettings && (
          <div className="absolute bottom-24 right-4 z-50 bg-gray-900/95 backdrop-blur-md border border-gray-700 rounded-lg w-80 shadow-[0_0_40px_rgba(0,0,0,0.6)] flex flex-col overflow-hidden transition-all animate-in fade-in slide-in-from-bottom-4">
              
              {/* 🟢 顶部标签栏 (Tab Header) */}
              <div className="flex bg-black/40 border-b border-gray-800">
                  <button 
                      onClick={() => setSettingsTab('neural')}
                      className={`flex-1 py-3 text-[10px] font-bold tracking-wider transition-colors flex items-center justify-center gap-1 ${settingsTab === 'neural' ? 'text-cyan-400 bg-cyan-950/30 border-b-2 border-cyan-400' : 'text-gray-500 hover:text-gray-300'}`}
                  >
                      <Cpu size={14} /> NEURAL
                  </button>
                  <button 
                      onClick={() => setSettingsTab('visual')}
                      className={`flex-1 py-3 text-[10px] font-bold tracking-wider transition-colors flex items-center justify-center gap-1 ${settingsTab === 'visual' ? 'text-pink-400 bg-pink-950/30 border-b-2 border-pink-400' : 'text-gray-500 hover:text-gray-300'}`}
                  >
                      <ImageIcon size={14} /> VISUAL
                  </button>
                  <button 
                      onClick={() => setSettingsTab('audio')}
                      className={`flex-1 py-3 text-[10px] font-bold tracking-wider transition-colors flex items-center justify-center gap-1 ${settingsTab === 'audio' ? 'text-violet-400 bg-violet-950/30 border-b-2 border-violet-400' : 'text-gray-500 hover:text-gray-300'}`}
                  >
                      <Volume2 size={14} /> AUDIO
                  </button>
                  <button 
                      onClick={() => setSettingsTab('system')}
                      className={`flex-1 py-3 text-[10px] font-bold tracking-wider transition-colors flex items-center justify-center gap-1 ${settingsTab === 'system' ? 'text-emerald-400 bg-emerald-950/30 border-b-2 border-emerald-400' : 'text-gray-500 hover:text-gray-300'}`}
                  >
                      <Settings size={14} /> SYSTEM
                  </button>
                  
              </div>

              {/* 🟢 内容区域 (Content) */}
              <div className="p-4 max-h-[60vh] overflow-y-auto custom-scrollbar space-y-4">

                  {/* ========================================================= */}
                  {/* 🧠 标签页 1: NEURAL (AI 大脑 & 对话 Key) */}
                  {/* ========================================================= */}
                  {settingsTab === 'neural' && (
                      <div className="space-y-4 animate-in fade-in zoom-in-95 duration-200">
                          
                          {/* 1. 提供商选择 */}
                          <div>
                              <div className="text-[10px] text-gray-400 font-bold mb-1">AI BRAIN (PROVIDER)</div>
                              <select 
                                  value={aiProvider}
                                  onChange={(e) => {
                                      setAiProvider(e.target.value);
                                      // 自动填默认值
                                      if (e.target.value === 'google') {
                                          setAiBaseUrl("https://generativelanguage.googleapis.com");
                                          setAiModel("gemini-2.5-flash-preview-09-2025");
                                      } else if (e.target.value === 'openai') {
                                          setAiBaseUrl("https://api.openai.com/v1");
                                          setAiModel("gpt-4o");
                                      }
                                  }}
                                  className="w-full bg-black/50 border border-gray-600 text-[10px] text-white p-2 rounded outline-none focus:border-cyan-500"
                              >
                                  <option value="google">Google Gemini</option>
                                  <option value="openai">OpenAI / Compatible</option>
                              </select>
                          </div>

                          {/* 2. Base URL (OpenAI Only) */}
                          {aiProvider === 'openai' && (
                              <div>
                                  <div className="text-[10px] text-gray-500 mb-1">API BASE URL</div>
                                  <input 
                                      type="text" 
                                      value={aiBaseUrl}
                                      onChange={(e) => setAiBaseUrl(e.target.value)}
                                      placeholder="https://api.openai.com/v1"
                                      className="w-full bg-black/50 border border-gray-600 p-2 text-[10px] text-cyan-400 rounded outline-none font-mono"
                                  />
                                  <div className="flex gap-1 mt-1 justify-end flex-wrap">
                                      <button onClick={() => setAiBaseUrl("https://api.deepseek.com")} className="text-[9px] bg-gray-800 px-2 py-0.5 rounded hover:text-white transition-colors">DeepSeek</button>
                                      <button onClick={() => setAiBaseUrl("https://api.moonshot.cn/v1")} className="text-[9px] bg-gray-800 px-2 py-0.5 rounded hover:text-white transition-colors">Kimi</button>
                                      <button onClick={() => setAiBaseUrl("http://localhost:11434/v1")} className="text-[9px] bg-gray-800 px-2 py-0.5 rounded hover:text-white transition-colors">Ollama</button>
                                  </div>
                              </div>
                          )}

                          {/* 3. 模型名称 */}
                          <div>
                              <div className="text-[10px] text-gray-500 mb-1">MODEL NAME</div>
                              <input 
                                  type="text" 
                                  value={aiModel}
                                  onChange={(e) => setAiModel(e.target.value)}
                                  placeholder="e.g. gpt-4o"
                                  className="w-full bg-black/50 border border-gray-600 p-2 text-[10px] text-yellow-400 rounded outline-none font-mono"
                              />
                          </div>

                          <hr className="border-gray-800" />

                          {/* 4. 对话 API Key */}
                          <div>
                              <div className="text-[10px] text-gray-400 font-bold mb-1 flex justify-between">
                                  <span>{aiProvider === 'google' ? "GEMINI KEY" : "OPENAI KEY"}</span>
                                  <span className={userApiKey ? 'text-emerald-500' : (aiProvider === 'google' ? 'text-blue-500' : 'text-red-500')}>
                                      {userApiKey ? "● Custom" : (aiProvider === 'google' ? "● Default" : "● Required")}
                                  </span>
                              </div>
                              <input 
                                  type="password" 
                                  value={userApiKey}
                                  onChange={(e) => handleSaveApiKey(e.target.value)}
                                  placeholder={aiProvider === 'google' ? "Leave empty for Default" : "sk-..."}
                                  className={`w-full bg-black/50 border p-2 text-[10px] text-emerald-400 rounded outline-none font-mono ${userApiKey ? 'border-emerald-500/50' : 'border-gray-600'}`}
                              />
                              <div className="text-[9px] text-gray-600 mt-1 text-right">
                                  {aiProvider === 'google' ? "Using free quota if empty" : "Key strictly required"}
                              </div>
                          </div>
                      </div>
                  )}

                  {/* ========================================================= */}
                  {/* 👁️ 标签页 2: VISUAL (高级绘图设置) - 这里保留了你的所有代码 */}
                  {/* ========================================================= */}
                  {settingsTab === 'visual' && (
                      <div className="space-y-4 animate-in fade-in zoom-in-95 duration-200">
                          
                          {/* 1. 引擎选择 */}
                          <div>
                              <div className="text-[10px] text-gray-400 font-bold mb-1">IMAGE ENGINE</div>
                              <select 
                                  value={imageEngine}
                                  onChange={(e) => {
                                      // ✅ 只是切换当前的引擎状态，不保存，也不重置参数
                                      setImageEngine(e.target.value);
                                      
                                      // ⚠️ 我把下面这几行自动填名的代码注释掉了
                                      // 这样，如果你存了 "flux-schnell"，切去谷歌再切回来，它还是 "flux-schnell"
                                      // 不会被自动覆盖成 "dall-e-3"
                                      
                                      /* if (e.target.value === 'google') handleSaveImageModel('imagen-3.0-generate-001');
                                      else if (e.target.value === 'openai') handleSaveImageModel('dall-e-3');
                                      */
                                  }}
                                  className="w-full bg-black/50 border border-gray-600 text-[10px] text-white p-2 rounded outline-none focus:border-pink-500"
                              >
                                  <option value="pollinations">☁️ Pollinations (Free)</option>
                                  <option value="google">🎨 Google Imagen</option>
                                  <option value="openai">🔑 OpenAI / Compatible</option>
                                  <option value="local">🖥️ Local Stable Diffusion</option>
                              </select>
                          </div>

                          {/* 1. 引擎选择 (原有的) */}
                          {/* ... */}

                          {/* 👇 [修改] 分辨率设置 (快捷键 + 自由输入) */}
                          <div>
                              <div className="text-[10px] text-gray-400 font-bold mb-1 flex justify-between">
                                  <span>IMAGE SIZE (PX)</span>
                                  <span className="text-gray-500">{imageWidth} x {imageHeight}</span>
                              </div>
                              
                              {/* 1. 快捷预设按钮 */}
                              <div className="flex gap-1 mb-2">
                                  <button onClick={() => handleSaveImageSize(512, 768)} className="flex-1 py-1 bg-gray-800 hover:bg-gray-700 border border-gray-600 rounded text-[9px] text-gray-300">Portrait<br/>512x768</button>
                                  <button onClick={() => handleSaveImageSize(512, 512)} className="flex-1 py-1 bg-gray-800 hover:bg-gray-700 border border-gray-600 rounded text-[9px] text-gray-300">Square<br/>512x512</button>
                                  <button onClick={() => handleSaveImageSize(768, 512)} className="flex-1 py-1 bg-gray-800 hover:bg-gray-700 border border-gray-600 rounded text-[9px] text-gray-300">Land<br/>768x512</button>
                                  <button onClick={() => handleSaveImageSize(832, 1216)} className="flex-1 py-1 bg-indigo-900/30 hover:bg-indigo-800/50 border border-indigo-500/50 rounded text-[9px] text-indigo-300">SDXL<br/>High</button>
                              </div>

                              {/* 2. 自由输入框 */}
                              <div className="flex gap-2 items-center">
                                  <div className="relative flex-1">
                                      <span className="absolute left-2 top-1.5 text-[9px] text-gray-500">W</span>
                                      <input 
                                          type="number" 
                                          value={imageWidth} 
                                          onChange={(e) => handleSaveImageSize(parseInt(e.target.value) || 512, imageHeight)}
                                          className="w-full bg-black/50 border border-gray-600 pl-5 pr-1 py-1 text-[10px] text-white rounded outline-none focus:border-pink-500"
                                      />
                                  </div>
                                  <span className="text-gray-500 text-[10px]">x</span>
                                  <div className="relative flex-1">
                                      <span className="absolute left-2 top-1.5 text-[9px] text-gray-500">H</span>
                                      <input 
                                          type="number" 
                                          value={imageHeight} 
                                          onChange={(e) => handleSaveImageSize(imageWidth, parseInt(e.target.value) || 768)}
                                          className="w-full bg-black/50 border border-gray-600 pl-5 pr-1 py-1 text-[10px] text-white rounded outline-none focus:border-pink-500"
                                      />
                                  </div>
                              </div>
                          </div>

                          {/* 2. Pollinations 配置 */}
                          {imageEngine === 'pollinations' && (
                              <div className="bg-gray-800/20 p-2 rounded border border-gray-700/50">
                                  <div className="text-[9px] text-gray-500 mb-1">Pollinations Base URL</div>
                                  <input type="text" defaultValue={typeof cloudImageUrl !== 'undefined' ? cloudImageUrl : ''} onBlur={e=>typeof setCloudImageUrl !== 'undefined' && setCloudImageUrl(e.target.value)} className="w-full bg-black/50 border border-gray-600 p-1 text-[10px] text-cyan-400 rounded outline-none font-mono" />
                              </div>
                          )}

                          {/* 3. OpenAI / Flux / Compatible 配置 */}
                          {imageEngine === 'openai' && (
                              <div className="space-y-2 bg-gray-800/20 p-2 rounded border border-gray-700/50">
                                  <div>
                                      <div className="text-[9px] text-gray-500 mb-1">API URL (Optional)</div>
                                      <input type="text" defaultValue={imageApiUrl} onBlur={e=>handleSaveImageApiUrl(e.target.value)} placeholder="https://api.openai.com/v1/images/generations" className="w-full bg-black/50 border border-gray-600 p-1 text-[10px] text-yellow-400 rounded outline-none font-mono" />
                                  </div>
                                  <div>
                                      {/* ✅ 这里是 OpenAI 的模型选择 */}
                                      <div className="text-[9px] text-gray-500 mb-1">Model Name</div>
                                      <input type="text" defaultValue={imageModel} onBlur={e=>handleSaveImageModel(e.target.value)} placeholder="dall-e-3 / flux-schnell" className="w-full bg-black/50 border border-gray-600 p-1 text-[10px] text-white rounded outline-none font-mono" />
                                  </div>
                                  <div>
                                      <div className="text-[9px] text-gray-500 mb-1">API Key</div>
                                      <input type="password" value={imageApiKey} onChange={e=>handleSaveImageApiKey(e.target.value)} placeholder="sk-..." className="w-full bg-black/50 border border-gray-600 p-1 text-[10px] text-emerald-400 rounded outline-none font-mono" />
                                  </div>
                              </div>
                          )}

                          {/* 4. Google Imagen 配置 */}
                          {imageEngine === 'google' && (
                              <div className="space-y-2 bg-gray-800/20 p-2 rounded border border-gray-700/50">
                                  <div>
                                      <div className="text-[9px] text-gray-500 mb-1">Google API Key</div>
                                      <input type="password" value={imageApiKey} onChange={e=>handleSaveImageApiKey(e.target.value)} placeholder="AIzaSy..." className="w-full bg-black/50 border border-gray-600 p-1 text-[10px] text-blue-400 rounded outline-none font-mono" />
                                  </div>
                                  {/* ✅ 新增：Google 也可以选模型了！ */}
                                  <div>
                                      <div className="text-[9px] text-gray-500 mb-1">Model Name</div>
                                      <input 
                                          type="text" 
                                          defaultValue={imageModel} 
                                          onBlur={e=>handleSaveImageModel(e.target.value)} 
                                          placeholder="imagen-3.0-generate-001" 
                                          className="w-full bg-black/50 border border-gray-600 p-1 text-[10px] text-white rounded outline-none font-mono" 
                                      />
                                      <div className="text-[9px] text-gray-600 mt-1">
                                          Default: <span className="text-gray-500">imagen-3.0-generate-001</span><br/>
                                          Fast: <span className="text-gray-500">imagen-3.0-fast-generate-001</span>
                                      </div>
                                  </div>
                              </div>
                          )}

                          {/* 5. Local SD 提示 */}
                          {imageEngine === 'local' && (
                              <div className="text-[9px] text-gray-400 bg-emerald-900/20 border border-emerald-900 p-2 rounded">
                                  Ensure SD WebUI running with: <br/>
                                  <code className="text-emerald-400">--api --cors-allow-origins="*"</code>
                              </div>
                          )}
                      </div>
                  )}

                  {/* ========================================================= */}
                  {/* 🔊 标签页 4: AUDIO (Per-Character Config) */}
                  {/* ========================================================= */}
                  {settingsTab === 'audio' && (
                      <div className="space-y-4 animate-in fade-in zoom-in-95 duration-200">
                          
                          <div className={`text-xs font-bold text-center border-b border-gray-800 pb-2 ${themeColorClass}`}>
                              CONFIG: {currentChar.name.toUpperCase()} [{inputLang.split('-')[0].toUpperCase()}]
                          </div>

                          {/* 使用 IIFE 读取当前配置用于渲染 */}
                          {(() => {
                              // 1. 读取当前状态
                              const cfg = getTtsConfig(activeChar, inputLang);
                              const currentEngine = cfg.activeEngine; // 'native', 'local', 'custom_api'

                              // 封装一个即时保存的简易函数
                              const updateField = (field, value) => {
                                  handleSaveTtsProfile(currentEngine, { [field]: value });
                              };

                              return (
                                <>
                                  {/* 1. 引擎选择 (三选一) */}
                                  <div>
                                      <div className="text-[10px] text-gray-400 font-bold mb-1">VOICE ENGINE</div>
                                      <select 
                                          value={currentEngine}
                                          // 切换引擎时，只需要调用保存函数更新 activeEngine 即可
                                          onChange={(e) => handleSaveTtsProfile(e.target.value, {})}
                                          className="w-full bg-black/50 border border-gray-600 text-[10px] text-white p-2 rounded outline-none focus:border-violet-500"
                                      >
                                          <option value="native">🤖 Native (Browser)</option>
                                          <option value="local">🏠 Local Port (GPT-SoVITS)</option>
                                          <option value="custom_api">☁️ Cloud API (Google/OpenAI)</option>
                                      </select>
                                  </div>

                                  {/* 2. 语速滑块 (所有模式通用) */}
                                  <div className="bg-gray-800/30 p-2 rounded border border-gray-700/50 mt-2">
                                      <div className="text-[10px] text-gray-400 flex justify-between mb-1">
                                          <span>SPEED RATE</span>
                                          <span className="text-cyan-400 font-bold">{cfg.speed}x</span>
                                      </div>
                                      <input 
                                          type="range" min="0.25" max="2.0" step="0.05" 
                                          value={cfg.speed} 
                                          onChange={(e) => updateField('speed', e.target.value)} 
                                          className="w-full h-1 bg-gray-700 accent-cyan-500 cursor-pointer appearance-none rounded-full"
                                      />
                                  </div>

                                  {/* 3. 参数配置区 (只有 Local 和 Cloud 显示) */}
                                  {(currentEngine === 'local' || currentEngine === 'custom_api') && (
                                      <div className="space-y-2 bg-gray-800/20 p-2 rounded border border-gray-700/50 mt-2">
                                          
                                          {/* API URL */}
                                          <div>
                                              <div className="text-[9px] text-gray-500 mb-1">
                                                  {currentEngine === 'local' ? "Local Address" : "API Endpoint"}
                                              </div>
                                              <input 
                                                  type="text" 
                                                  value={cfg.url}
                                                  onChange={(e) => updateField('url', e.target.value)}
                                                  placeholder={currentEngine === 'local' ? "http://127.0.0.1:9880..." : "https://api..."}
                                                  className="w-full bg-black/50 border border-gray-600 p-1 text-[10px] text-cyan-400 rounded outline-none font-mono" 
                                              />
                                          </div>

                                          {/* Voice ID */}
                                          <div>
                                              <div className="text-[9px] text-gray-500 mb-1">Voice ID</div>
                                              <input 
                                                  type="text" 
                                                  value={cfg.voice}
                                                  onChange={(e) => updateField('voice', e.target.value)}
                                                  placeholder="Model ID / Filename"
                                                  className="w-full bg-black/50 border border-gray-600 p-1 text-[10px] text-yellow-400 rounded outline-none font-mono" 
                                              />
                                          </div>
                                          
                                          {/* API Key (Local 模式通常不需要，但也留着) */}
                                          <div className="flex gap-2">
                                              <div className="flex-1">
                                                  <div className="text-[9px] text-gray-500 mb-1">API Key</div>
                                                  <input 
                                                      type="password" 
                                                      value={cfg.key}
                                                      onChange={(e) => updateField('key', e.target.value)}
                                                      className="w-full bg-black/50 border border-gray-600 p-1 text-[10px] text-emerald-400 rounded outline-none font-mono" 
                                                  />
                                              </div>
                                          </div>

                                          {/* 测试按钮 */}
                                          <div className="flex justify-end mt-2 pt-2 border-t border-gray-700/30">
                                              <button 
                                                  onClick={() => {
                                                      const testMsg = inputLang.startsWith('zh') ? "测试语音连接。" : "Audio check.";
                                                      handleAmadeusSpeak(testMsg);
                                                  }}
                                                  className="flex items-center gap-2 px-4 py-1.5 bg-emerald-900/50 hover:bg-emerald-800 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold rounded transition-all active:scale-95"
                                              >
                                                  <Play size={12} /> TEST
                                              </button>
                                          </div>
                                      </div>
                                  )}
                                </>
                              );
                          })()}
                          
                          <div className="text-[9px] text-gray-600 italic border-t border-gray-800 pt-2 text-center">
                             Settings are saved per <strong>Character</strong> AND <strong>Language</strong>.
                          </div>
                      </div>
                  )}

                  {/* ========================================================= */}
                  {/* ⚙️ 标签页 3: SYSTEM (杂项、音频、账户) */}
                  {/* ========================================================= */}
                  {settingsTab === 'system' && (
                      <div className="space-y-4 animate-in fade-in zoom-in-95 duration-200">
                          
                          {/* 用户名 */}
                          <div>
                              <div className="text-[10px] text-gray-400 font-bold mb-1">USER ID</div>
                              <input 
                                  type="text" 
                                  defaultValue={userName}
                                  onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                          handleSaveName(e.target.value);
                                          alert("Name Updated!");
                                      }
                                  }}
                                  placeholder="Change Name..."
                                  className="w-full bg-black/50 border border-gray-600 p-2 text-[10px] text-white rounded focus:border-cyan-500 outline-none"
                              />
                          </div>

                          <hr className="border-gray-800" />

                          {/* 音频设置 */}
                          <div className="space-y-3">
                              <div>
                                  <div className="text-[10px] text-gray-400 flex justify-between mb-1">
                                      <span>VOICE VOL</span><span>{Math.round(ttsVolume * 100)}%</span>
                                  </div>
                                  <input type="range" min="0" max="1" step="0.1" value={ttsVolume} onChange={e=>setTtsVolume(parseFloat(e.target.value))} className="w-full h-1 bg-gray-700 accent-emerald-500 cursor-pointer appearance-none rounded-full"/>
                              </div>
                              <div>
                                  <div className="text-[10px] text-gray-400 flex justify-between mb-1">
                                      <span>MUSIC VOL</span><span>{Math.round(bgmVolume * 100)}%</span>
                                  </div>
                                  <input type="range" min="0" max="1" step="0.1" value={bgmVolume} onChange={e=>setBgmVolume(parseFloat(e.target.value))} className="w-full h-1 bg-gray-700 accent-violet-500 cursor-pointer appearance-none rounded-full"/>
                              </div>
                          
                          </div>

                          <hr className="border-gray-800" />

                          {/* 👇 [新增] 记忆深度滑块 */}
                          <div>
                              <div className="text-[10px] text-gray-400 flex justify-between mb-1">
                                  <span>MEMORY DEPTH</span>
                                  <span className={contextLimit > 50 ? "text-pink-500" : "text-gray-300"}>
                                      {contextLimit} msgs
                                  </span>
                              </div>
                              <input 
                                  type="range" 
                                  min="10" 
                                  max="500" // 建议最大 100，如果你用 Gemini Flash 可以改到 500
                                  step="10" 
                                  value={contextLimit} 
                                  onChange={e => handleSaveContextLimit(e.target.value)} 
                                  className="w-full h-1 bg-gray-700 accent-pink-500 cursor-pointer appearance-none rounded-full"
                              />
                              <div className="text-[9px] text-gray-600 text-right mt-1">
                                  {contextLimit <= 20 ? "Fast & Cheap" : (contextLimit >= 80 ? "Deep Memory (Slower)" : "Balanced")}
                              </div>
                          </div>

                          <hr className="border-gray-800" />

{/* DATA BACKUP & RESTORE */}
<div>
  <div className="text-[10px] text-gray-400 font-bold mb-2">DATA ARCHIVE</div>
  <div className="flex gap-2">
    {/* 导出按钮 */}
    <button 
      onClick={exportMemories}
      disabled={!user}
      className="flex-1 py-2 bg-blue-900/20 hover:bg-blue-600/40 text-blue-400 border border-blue-800/50 rounded text-[10px] transition-all flex items-center justify-center gap-2 disabled:opacity-30 disabled:cursor-not-allowed"
    >
      <FileJson size={14} /> BACKUP (DL)
    </button>

    {/* 导入按钮 (利用 label 触发隐藏的 input) */}
    <label className={`flex-1 py-2 bg-emerald-900/20 hover:bg-emerald-600/40 text-emerald-400 border border-emerald-800/50 rounded text-[10px] transition-all flex items-center justify-center gap-2 cursor-pointer ${!user ? 'opacity-30 pointer-events-none' : ''}`}>
      <Upload size={14} /> RESTORE
      <input 
        type="file" 
        accept=".json" 
        onChange={importMemories}
        className="hidden" 
      />
    </label>
  </div>
  <div className="text-[9px] text-gray-600 mt-1 text-center">
    * Backup saves all chat history to a JSON file.
  </div>
</div>

<hr className="border-gray-800" />

                          {/* 紧急 & 退出 */}
                          <button 
                              onClick={undoLastMessage}
                              className="w-full py-2 bg-yellow-900/20 hover:bg-yellow-600/40 text-yellow-500 border border-yellow-800/50 rounded text-[10px] transition-all flex items-center justify-center gap-2"
                          >
                              ⏪ UNDO LAST TURN
                          </button>

                          {user && (
                              <div className="pt-2">
                                  <div className="text-[9px] text-gray-600 mb-1 text-center truncate">{user.email || "Anonymous"}</div>
                                  <button 
                                      onClick={() => { signOut(auth); setShowSettings(false); setConnectionState('disconnected'); }} 
                                      className="w-full py-2 bg-red-900/20 hover:bg-red-600/40 text-red-500 border border-red-800/50 rounded text-[10px] transition-all flex items-center justify-center gap-2"
                                  >
                                      <Trash2 size={12} /> SIGN OUT
                                  </button>
                              </div>
                          )}
                      </div>
                  )}

              </div>
          </div>
      )}
      {showLogs && (
  <div className="absolute inset-0 z-50 bg-black/95 p-4 pt-14 overflow-y-auto">
    {/* 顶部切换：对话 / 日记 */}
    <div className="flex gap-2 mb-4 text-xs">
      <button
        onClick={() => setLogViewMode('chat')}
        className={`px-3 py-1 border rounded ${
          logViewMode === 'chat'
            ? themeBgClass
            : 'border-gray-700 text-gray-400'
        }`}
      >
        对话记录
      </button>
      <button
        onClick={() => setLogViewMode('diary')}
        className={`px-3 py-1 border rounded ${
          logViewMode === 'diary'
            ? themeBgClass
            : 'border-gray-700 text-gray-400'
        }`}
      >
        内心日记
      </button>
    </div>

    {logViewMode === 'chat' ? (
      // ==== 原来的对话 LOG ====
      <div className="space-y-2">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`border-l-2 pl-2 ${
              m.role === 'model'
                ? themeColorClass
                : 'border-gray-500 text-gray-300'
            }`}
          >
            <div className="text-[10px] opacity-50 mb-1">
              {m.role === 'model' ? currentChar.name : userName}
            </div>
            {m.text}
          </div>
        ))}

        <div className="text-xs text-gray-500 mt-4 border-t border-gray-800 pt-2 whitespace-pre-wrap">
          {debugInfo}
        </div>

        {/* 保留你的锚点，打开时滚到底 */}
        <div ref={logEndRef} />
      </div>
    ) : (
      // ==== 新增：内心日记列表 ====
      <div className="space-y-3 text-xs">
        {diaryHistory.length === 0 && (
          <div className="text-gray-500">
            暂时还没有内心日记。先在角色界面点 LOG 生成一份吧。
          </div>
        )}

        {diaryHistory.map((d, idx) => (
          <div
            key={idx}
            className="border border-gray-700 rounded p-2 bg-black/60"
          >
            <div className="text-[10px] text-gray-500 mb-1">
              {d.timestamp
                ? new Date(d.timestamp).toLocaleString()
                : 'No Timestamp'}
            </div>
            <div className="whitespace-pre-wrap">{d.text}</div>
          </div>
        ))}
      </div>
    )}

    <button
      onClick={() => setShowLogs(false)}
      className={`mt-4 w-full py-3 ${themeBgClass} text-white text-xs sticky bottom-0`}
    >
      CLOSE LOGS
    </button>
  </div>
)}


      {/* Header */}
      <div className="bg-black/80 border-b border-gray-800 p-2 md:px-4 flex justify-between items-center backdrop-blur-sm z-20 shrink-0 h-12 md:h-14">
        <div className={`flex items-center gap-2 md:gap-4 ${themeColorClass}`}>
          <div className="flex gap-1 items-center"><Wifi size={14} /><span className="text-[10px] md:text-xs hidden md:inline">Stable</span></div>
          <div className="flex gap-1 items-center"><Database size={14} /><span className="text-[10px] md:text-xs">Mem: {messages.length}</span></div>
        </div>
        <div className={`${themeColorClass} font-bold tracking-widest text-xs md:text-sm uppercase`}>{activeChar === 'sysadmin' ? 'SYSTEM CORE' : `AMADEUS: ${currentChar.name}`}</div>
      </div>

      {/* Main Visual */}
      <div className="flex-1 relative flex flex-col items-center justify-center p-2 overflow-hidden group">
        
        {/* ==================== LAYER 1: 角色专属背景图 (普通角色JPG / 管理员SVG) ==================== */}
        <div className="absolute inset-0 z-0 bg-black"> 
             {/* 逻辑修改：
                1. 如果是管理员 (sysadmin)，加载 bg_sysadmin.svg
                2. 如果是其他人，加载 bg_角色名.jpg
             */}
             <img 
                key={activeChar} 
                src={activeChar === 'sysadmin' ? `/bg_${activeChar}.svg` : `/bg_${activeChar}.jpg`} 
                onError={(e) => {
                    // 如果 SVG 加载失败，尝试加载 PNG (容错处理)
                    if (activeChar === 'sysadmin' && e.target.src.endsWith('.svg')) {
                        e.target.src = `/bg_${activeChar}.png`;
                    } else {
                        e.target.style.display = 'none';
                    }
                }} 
                // 样式区别：
                // 管理员：opacity-30 (稍微亮一点), 不模糊, object-contain (保持Logo比例居中) 或 object-cover (铺满)
                // 其他人：opacity-20 (暗一点), blur-sm (模糊), object-cover (铺满)
                className={`
                    w-full h-full transition-all duration-1000
                    ${activeChar === 'sysadmin' 
                        ? 'object-contain opacity-30 scale-90'  // 管理员 Logo 样式：完整显示、不模糊、稍微缩小一点留边
                        : 'object-cover blur-sm opacity-20 scale-110' // 普通角色壁纸样式
                    }
                `}
                style={{ 
                    animation: 'bgFadeIn 1.5s ease-out forwards' 
                }}
                alt="bg"
             />
             
             {/* 渐变遮罩 (让背景融入黑色，只在 sysadmin 时稍微减弱遮罩，让 Logo 更清楚) */}
             <div className={`absolute inset-0 ${activeChar === 'sysadmin' ? 'bg-black/40' : 'bg-[radial-gradient(circle_at_center,transparent_0%,#111827_100%)]'}`}></div>
        </div>

        {/* ==================== LAYER 2: 动态音频波形 (伪装版) ==================== */}
        {/* 当状态是 speaking/listening 时，线条高度随机跳动 */}
        {/* <div className="absolute top-1/2 left-0 w-full flex justify-center items-center gap-2 opacity-90 pointer-events-none z-10 -translate-y-1/2">
            {[...Array(12)].map((_, i) => (
                <div 
                    key={i} 
                    className={`w-1 md:w-2 bg-${currentChar.theme}-500 rounded-full transition-all duration-100 ease-in-out`}
                    style={{
                        // 随机基准高度 + 说话时的动态高度
                        height: (interactionState === 'speaking' || interactionState === 'listening')
                            ? `${Math.random() * 150 + 20}px` 
                            : '4px',
                        // 让波形从中间向两边扩散变淡
                        opacity: 1 - (Math.abs(i - 6) * 0.15) 
                    }}
                />
            ))}
        </div> */}

        {/* ==================== LAYER 3: 原始科技网格 (保留) ==================== */}
        <div className="absolute inset-0 opacity-10 pointer-events-none z-0" style={{ backgroundImage: `linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)`, backgroundSize: '40px 40px', color: currentChar.theme === 'cyan' ? '#00ffff' : (currentChar.theme === 'emerald' ? '#10b981' : '#ffffff') }}></div>
        
        {/* ==================== LAYER 4: CRT 扫描线特效 ==================== */}
        <div className="absolute inset-0 z-10 pointer-events-none opacity-20" 
             style={{ 
                 background: 'linear-gradient(rgba(18, 16, 16, 0) 50%, rgba(0, 0, 0, 0.25) 50%), linear-gradient(90deg, rgba(255, 0, 0, 0.06), rgba(0, 255, 0, 0.02), rgba(0, 0, 255, 0.06))',
                 backgroundSize: '100% 2px, 3px 100%'
             }}
        ></div>

        {/* 定义动画的关键帧 */}
        <style>{`
            @keyframes bgFadeIn {
                from { opacity: 0; transform: scale(1.1); }
                to { opacity: 0.35; transform: scale(1.0); } 
            }
        `}</style>

        {/* 👇 新增：左侧切换箭头 (绝对定位) */}
        <button 
            onClick={() => cycleChar('prev')} 
            className="absolute left-2 md:left-8 z-30 p-3 rounded-full bg-black/20 hover:bg-black/60 text-gray-600 hover:text-white border border-transparent hover:border-gray-600 transition-all duration-300 hover:scale-110"
            title="Previous Channel"
        >
            <ChevronLeft size={24} />
        </button>

        {/* 中间头像区域 */}
        <div className="z-10 transform transition-transform flex flex-col items-center justify-center w-full">
           <div className="relative w-56 h-56 md:w-96 md:h-96 transition-all duration-500">
               {/* 这里的 Key 很重要，强制 React 在切换角色时重新渲染动画 */}
               <AvatarRenderer key={activeChar} charId={activeChar} state={interactionState} />
           </div>
           
           {/* 推荐话题 (如果你想保留的话，不想保留删掉下面这行即可) */}
           {/* 👇 新代码：RPG 风格竖向选择菜单 👇 */}
      {suggestedTopics.length > 0 && (
        <div className="absolute bottom-24 left-0 right-0 z-40 flex flex-col items-center animate-in fade-in slide-in-from-bottom-6 duration-300">
          <div className="w-full max-w-md px-4 flex flex-col gap-3">
            
            {/* 选项列表 */}
            {suggestedTopics.map((t, i) => (
              <button
                key={i}
                onClick={() => handleSendMessage(t)}
                className={`
                  relative w-full text-left group
                  py-4 px-6 
                  bg-black/80 backdrop-blur-xl 
                  border-l-4 ${themeBorderClass} border-y border-r border-gray-800
                  hover:bg-gray-900 hover:border-r-${currentChar.theme}-500 hover:scale-[1.02]
                  transition-all duration-200 ease-out
                  shadow-[0_4px_20px_rgba(0,0,0,0.5)]
                `}
              >
                {/* 装饰：序号 */}
                <span className={`
                  absolute top-1/2 -translate-y-1/2 left-2 
                  text-[40px] font-black opacity-10 
                  ${themeColorClass} group-hover:opacity-20 transition-opacity select-none
                `}>
                  0{i + 1}
                </span>

                {/* 文本内容 */}
                <span className={`relative z-10 text-sm md:text-base font-medium text-gray-200 group-hover:${themeColorClass} transition-colors`}>
                  {t}
                </span>

                {/* 装饰：右侧箭头 */}
                <div className={`absolute right-4 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-all transform group-hover:translate-x-1 ${themeColorClass}`}>
                   <ChevronRight size={16} />
                </div>
              </button>
            ))}

            {/* 关闭/取消按钮 */}
            <button 
              onClick={() => setSuggestedTopics([])}
              className="self-center mt-2 text-[10px] text-gray-500 hover:text-gray-300 tracking-widest uppercase hover:underline decoration-gray-700 underline-offset-4 transition-colors"
            >
              Dismiss / Cancel
            </button>
          </div>
        </div>
      )}
        </div>

        {/* 👇 新增：右侧切换箭头 (绝对定位) */}
        <button 
            onClick={() => cycleChar('next')} 
            className="absolute right-2 md:right-8 z-30 p-3 rounded-full bg-black/20 hover:bg-black/60 text-gray-600 hover:text-white border border-transparent hover:border-gray-600 transition-all duration-300 hover:scale-110"
            title="Next Channel"
        >
            <ChevronRight size={24} />
        </button>

        {/* 摄像头窗口 */}
        {isCameraOn && (
          <div className={`absolute top-16 right-2 w-24 h-32 md:w-32 md:h-48 bg-black border-2 ${themeBorderClass} rounded overflow-hidden shadow-lg z-50`}>
            <video 
              ref={userVideoRef} 
              autoPlay 
              playsInline 
              muted 
              className="w-full h-full object-cover transform scale-x-[-1]" 
            />
          </div>
        )}

        {/* 底部消息气泡 */}
        <div className="absolute bottom-4 left-0 right-0 px-4 text-center pointer-events-none z-10 flex justify-center">
          {messages.length > 0 && (
            <div className={`inline-block bg-black/70 backdrop-blur-sm border ${themeBorderClass}/30 px-4 py-3 rounded-lg max-w-full md:max-w-2xl pointer-events-auto max-h-40 overflow-y-auto text-left`}>
                  <span className={`${themeColorClass} text-xs font-bold uppercase mb-1 block`}>{messages[messages.length - 1].role === 'model' ? (activeChar === 'sysadmin' ? 'SYSTEM' : currentChar.name) : userName}:</span>
                 <span className="text-sm md:text-base text-gray-100 whitespace-pre-wrap">
                     {(() => {
                         // 1. 获取原始文本
                         let txt = messages[messages.length - 1].text;

                         // 2. 🔴 核心修改：无差别删除所有 [ ] 及其内部的内容
                         // 不管是 [IMG:...] 还是 [SYSTEM:...] 还是 [动作]，统统删掉
                         txt = txt.replace(/\[.*?\]/g, '').trim();

                         // 3. 解析 **粗体** (保留这个功能)
                         const parts = txt.split(/\*\*(.*?)\*\*/g);

                         return parts.map((part, index) => 
                             // 奇数项是粗体，偶数项是普通文本
                             index % 2 === 1 ? (
                                 <strong key={index} className="text-emerald-400 font-bold text-lg">
                                     {part}
                                 </strong>
                             ) : (
                                 part
                             )
                         );
                     })()}
                 </span>
            </div>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="bg-black border-t border-gray-800 p-4 z-20">
        {activeChar === 'sysadmin' && (
             <div className="w-full max-w-2xl mx-auto mb-3 flex flex-col gap-2">

                 {/* 底部：状态栏 & 操作栏 */}
                 <div className="flex items-center justify-center gap-3 md:gap-6">
                     
                     {/* 左侧：监控状态 (带呼吸灯特效) */}
                     <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-emerald-500/20 bg-emerald-950/30 text-emerald-400 text-[10px] tracking-widest font-bold">
                         <span className="relative flex h-2 w-2">
                           <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                           <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                         </span>
                         SURVEILLANCE ACTIVE
                     </div>

                     {/* 右侧：全局重置 (低调的危险按钮) */}
                     <button 
                        onClick={wipeAllMemories} 
                        className="group flex items-center gap-2 px-3 py-1.5 rounded border border-red-900/30 hover:border-red-500/80 bg-transparent hover:bg-red-950/50 text-red-800 hover:text-red-500 text-[10px] tracking-wider transition-all duration-300"
                        title="Wipe all memories (Irreversible)"
                     >
                         <Trash2 size={12} className="opacity-50 group-hover:opacity-100 transition-opacity" />
                         <span className="opacity-50 group-hover:opacity-100 group-hover:font-bold transition-all">PURGE SYSTEM</span>
                     </button>
                 </div>
             </div>
        )}
        {activeChar !== 'sysadmin' && (
            <div className="flex flex-col items-center mb-2">
                {/* 👆 这里补上了缺失的父容器开始标签 */}
                
                <div className="flex justify-center flex-wrap gap-2 md:gap-4">
                    <button onClick={generateDiary} className={`text-[10px] flex items-center gap-1 ${themeColorClass} hover:text-white opacity-70 hover:opacity-100 px-2 py-1 rounded border border-transparent hover:border-current`}><BookOpen size={14} /> LOG</button>
                    <button onClick={generateTopics} className={`text-[10px] flex items-center gap-1 ${themeColorClass} hover:text-white opacity-70 hover:opacity-100 px-2 py-1 rounded border border-transparent hover:border-current`}><Sparkles size={14} /> TOPICS</button>
                    <button onClick={scanBond} className={`text-[10px] flex items-center gap-1 ${themeColorClass} hover:text-white opacity-70 hover:opacity-100 px-2 py-1 rounded border border-transparent hover:border-current`}><Heart size={14} /> BOND</button>
                    <button onClick={triggerEvent} className={`text-[10px] flex items-center gap-1 ${themeColorClass} hover:text-white opacity-70 hover:opacity-100 px-2 py-1 rounded border border-transparent hover:border-current`}><Zap size={14} /> EVENT</button>
                    <button onClick={generateGift} className={`text-[10px] flex items-center gap-1 ${themeColorClass} hover:text-white opacity-70 hover:opacity-100 px-2 py-1 rounded border border-transparent hover:border-current`}><Gift size={14} /> GIFT</button>
                    <button onClick={receiveFutureMail} className={`text-[10px] flex items-center gap-1 ${themeColorClass} hover:text-white opacity-70 hover:opacity-100 px-2 py-1 rounded border border-transparent hover:border-current`}><Mail size={14} /> MAIL</button>
                    <button onClick={wipeMemory} className={`text-[10px] flex items-center gap-1 text-red-500 hover:text-red-400 opacity-70 hover:opacity-100 px-2 py-1 rounded border border-transparent hover:border-current transition-colors`}><Trash2 size={14} /> WIPE</button>
                    
                </div>
                
                <div className="text-[10px] text-gray-600 mt-1 italic scale-90">
                    * 提示：如果对本系统有任何疑问或建议，请联系系统管理员AI
                </div>
                
            </div> 
            // 👆 这里是父容器的结束标签，必须和上面的开始标签配对
        )}

        <div className="max-w-3xl mx-auto flex flex-col gap-2 md:flex-row md:items-center md:gap-4">
            <div className={`flex-1 flex bg-gray-900/80 border border-gray-800 rounded md:rounded-full px-3 py-2 focus-within:${themeBorderClass} transition-colors order-1 md:order-2`}>
                <input type="text" value={inputText} onChange={(e) => setInputText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()} placeholder={`Msg in ${inputLang.split('-')[0].toUpperCase()}...`} className={`bg-transparent flex-1 outline-none placeholder-gray-700 text-sm ${themeColorClass}`} />
                <button onClick={() => handleSendMessage()} className={`${themeColorClass} hover:text-white ml-2 p-1`}><Send size={16} /></button>
            </div>
            <div className="flex justify-between items-center gap-2 order-2 md:order-1 w-full md:w-auto">
                <div className="flex gap-1 md:gap-2">
                    {/* 1. 挂断按钮 (已修改：点击停止语音) */}
                    <button 
                        onClick={() => { 
                            synthRef.current.cancel(); 
                            // 👇 新增：停止自定义播放器
                            if (audioPlayerRef.current) { audioPlayerRef.current.pause(); }
                            setInteractionState('idle'); // 🔴 新增：闭嘴
                            setConnectionState('disconnected'); 
                        }} 
                        className="p-2 md:p-3 rounded bg-red-900/20 border border-red-900 text-red-500"
                    >
                        <PhoneOff size={18} />
                    </button>
                    
                    {/* 2. 👇 新增：静音/有声切换按钮 (点击静音时立刻停止说话) */}
                    <button 
                        onClick={() => {
                            const newState = !isTtsEnabled;
                            setIsTtsEnabled(newState);
                            if (!newState) {
                                synthRef.current.cancel(); 
                                // 👇 新增：停止自定义播放器
                                if (audioPlayerRef.current) { audioPlayerRef.current.pause(); }
                            }

                            setInteractionState('idle'); // 🔴 新增：闭嘴
                        }} 
                        className={`p-2 md:p-3 rounded border transition-colors ${isTtsEnabled ? 'bg-gray-900 border-gray-700 text-gray-400' : 'bg-red-900/20 border-red-900 text-red-500'}`}
                    >
                        {isTtsEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
                    </button>

                    {/* 👇 [新增] BGM 音乐开关 */}
                    <button 
                        onClick={() => setIsBgmMuted(!isBgmMuted)} 
                        className={`p-2 md:p-3 rounded border transition-colors ${!isBgmMuted ? 'bg-gray-900 border-gray-700 text-cyan-400' : 'bg-red-900/20 border-red-900 text-red-500'}`}
                        title="Toggle BGM"
                    >
                        {/* 用个音乐图标，需要从 lucide-react 引入 Music */}
                        {!isBgmMuted ? <Music size={18} /> : <Music2 size={18} />} 
                    </button>

                    {/* 3. 摄像头按钮 (保持不变) */}
                    <button onClick={() => setIsCameraOn(!isCameraOn)} className={`p-2 md:p-3 rounded border transition-colors ${isCameraOn ? `${themeBgClass}/30 ${themeBorderClass} ${themeColorClass}` : 'bg-gray-900 border-gray-700 text-gray-400'}`}>{isCameraOn ? <Camera size={18} /> : <CameraOff size={18} />}</button>
                    
                    {/* 4. 语言切换按钮 (保持不变) */}
                    <button onClick={toggleLanguage} className="p-2 md:p-3 rounded bg-gray-900 border border-gray-700 text-gray-300 w-10 flex items-center justify-center text-[10px] font-bold">{inputLang.split('-')[0].toUpperCase()}</button>
                </div>
                <div className="flex gap-1 md:gap-2 md:order-3 relative">
                     <button onClick={toggleVoiceInput} className={`p-2 md:p-3 rounded transition-all duration-300 border ${interactionState === 'listening' ? 'bg-red-600 border-red-500 text-white animate-pulse' : `${themeBgClass}/30 ${themeBorderClass} ${themeColorClass}`}`}>{interactionState === 'listening' ? <MicOff size={18} /> : <Mic size={18} />}</button>
                     <button onClick={() => setShowSettings(!showSettings)} className={`p-2 md:p-3 rounded transition-colors ${showSettings ? `${themeBgClass} ${themeBorderClass} text-white` : 'bg-gray-900 border border-gray-700 text-gray-400'}`}><Settings size={18} /></button>
                     <button onClick={() => setShowLogs(!showLogs)} className="p-2 md:p-3 rounded bg-gray-900 border border-gray-700 text-gray-400"><MessageSquare size={18} /></button>
                </div>
            </div>
        </div>
      </div>
    </div>
  );
}