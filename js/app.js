/* ==========================================================================
   AETHERTASK APPLICATION CONTROLLER - LOGIC & REMINDER SYSTEM
   ========================================================================== */

// --- Safe Storage & CDN Helper Wrappers ---
const safeStorage = {
    _fallbackStore: {},
    getItem(key) {
        try {
            return localStorage.getItem(key);
        } catch (e) {
            console.warn(`localStorage read blocked for "${key}":`, e);
            return this._fallbackStore[key] || null;
        }
    },
    setItem(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch (e) {
            console.warn(`localStorage write blocked for "${key}":`, e);
            this._fallbackStore[key] = value;
        }
    },
    removeItem(key) {
        try {
            localStorage.removeItem(key);
        } catch (e) {
            console.warn(`localStorage remove blocked for "${key}":`, e);
        }
        delete this._fallbackStore[key];
    },
};

function safeCreateIcons() {
    if (typeof lucide !== 'undefined' && lucide && typeof lucide.createIcons === 'function') {
        try {
            lucide.createIcons();
        } catch (e) {
            console.error("Lucide failed to render icons:", e);
        }
    } else {
        console.warn("Lucide library is not loaded. Icons will not render.");
    }
}

// --- Global Application State ---
let tasksState = [];
let formSubtasks = []; // Temporary storage for subtasks when building a new task
let activeCategoryFilter = 'all';
let currentSearchQuery = '';
let soundEnabled = true;
let currentPanel = 'dashboard';

// --- Calendar State ---
let calendarSelectedDate = new Date(); // Defaults to today
let calendarViewedDate = new Date(); // Month currently viewed

// --- Reminder Engine Alarm Trackers ---
let activeAlarmTaskId = null;
let alarmAudioInterval = null;
let audioContext = null;

// --- DOM References ---
const elGreeting = document.getElementById('live-greeting');
const elDate = document.getElementById('live-date');
const elBtnSoundToggle = document.getElementById('btn-sound-toggle');
const elBtnThemeToggle = document.getElementById('btn-theme-toggle');
const elPanelDashboard = document.getElementById('panel-dashboard');
const elPanelPlanner = document.getElementById('panel-planner');
const elPanelTemplates = document.getElementById('panel-templates');
const elPanelReminders = document.getElementById('panel-reminders');

// Dashboard Elements
const elStatsTotalActive = document.getElementById('stats-total-active');
const elStatsCompletionRate = document.getElementById('stats-completion-rate');
const elStatsHighPriority = document.getElementById('stats-high-priority');
const elStatsActiveReminders = document.getElementById('stats-active-reminders');
const elSearchInput = document.getElementById('task-search-input');
const elCategoryFilterBar = document.getElementById('category-filter-bar');
const elTasksListRoot = document.getElementById('tasks-list-root');

// Form Elements
const elFormTask = document.getElementById('create-task-form');
const elInputTitle = document.getElementById('task-title');
const elInputDesc = document.getElementById('task-desc');
const elInputCategory = document.getElementById('task-category');
const elInputDueDate = document.getElementById('task-due-date');
const elInputPriority = document.querySelectorAll('.priority-option');
const elInputSubtask = document.getElementById('subtask-input');
const elBtnAddSubtask = document.getElementById('btn-add-subtask-chip');
const elSubtaskChipsContainer = document.getElementById('subtask-chips-container');
const elReminderToggle = document.getElementById('task-reminder-toggle');
const elReminderTimeGroup = document.getElementById('reminder-time-group');
const elReminderTime = document.getElementById('task-reminder-time');

// Calendar Elements
const elCalMonthYearLabel = document.getElementById('calendar-month-year-label');
const elCalGridRoot = document.getElementById('calendar-grid-root');
const elAgendaDateLabel = document.getElementById('agenda-date-label');
const elAgendaTasksRoot = document.getElementById('agenda-tasks-root');
const elBtnPrevMonth = document.getElementById('btn-prev-month');
const elBtnNextMonth = document.getElementById('btn-next-month');

// Reminders Panel Elements
const elRemindersListRoot = document.getElementById('reminders-list-root');
const elBtnRequestNotifications = document.getElementById('btn-request-notifications');
const elBtnTestSynth = document.getElementById('btn-test-synth');
const elBtnTestSpeech = document.getElementById('btn-test-speech');

// Alarm Modal Overlay Elements
const elAlarmOverlayRoot = document.getElementById('alarm-overlay-root');
const elAlarmTaskTitleLabel = document.getElementById('alarm-task-title-label');
const elAlarmTaskDescLabel = document.getElementById('alarm-task-desc-label');
const elAlarmBtnComplete = document.getElementById('alarm-btn-complete');
const elAlarmBtnSnooze = document.getElementById('alarm-btn-snooze');
const elAlarmBtnDismiss = document.getElementById('alarm-btn-dismiss');

// Active Selected Priority
let selectedFormPriority = 'low';

// ==========================================================================
// 1. APPLICATION INITIALIZATION & CONFIGURATION
// ==========================================================================

document.addEventListener('DOMContentLoaded', async () => {
    initTheme();
    initSoundSettings();
    initHeaderClock();
    
    // Set default date in task form to today
    const todayStr = new Date().toISOString().split('T')[0];
    if (elInputDueDate) elInputDueDate.value = todayStr;

    // Attach Event Listeners
    setupEventListeners();
    
    // Verify Profile Sign In Status
    checkLoginProfileInit();
    
    // Load state asynchronously from backend
    await loadStateFromStorage();
    
    // Start Alarm Checking Daemon (1 second interval loop)
    setInterval(checkRemindersDaemon, 1000);
});

// Event Listeners Routing
function setupEventListeners() {
    // Sidebar navigation
    document.querySelectorAll('.sidebar .menu-item').forEach(item => {
        item.addEventListener('click', (e) => {
            const clickedItem = e.currentTarget;
            const targetPanel = clickedItem.getAttribute('data-panel');
            
            // Toggle active menu item
            document.querySelectorAll('.sidebar .menu-item').forEach(m => m.classList.remove('active'));
            clickedItem.classList.add('active');
            
            switchPanel(targetPanel);
        });
    });

    // Sound toggle
    elBtnSoundToggle.addEventListener('click', toggleSoundEffects);
    
    // Theme toggle
    elBtnThemeToggle.addEventListener('click', toggleTheme);

    // Form priority buttons
    elInputPriority.forEach(opt => {
        opt.addEventListener('click', (e) => {
            elInputPriority.forEach(o => o.classList.remove('active'));
            e.target.classList.add('active');
            selectedFormPriority = e.target.getAttribute('data-priority');
        });
    });

    // Form subtask chips builder
    elBtnAddSubtask.addEventListener('click', addSubtaskChip);
    elInputSubtask.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            addSubtaskChip();
        }
    });

    // Form reminder toggle slide down input
    elReminderToggle.addEventListener('change', () => {
        if (elReminderToggle.checked) {
            elReminderTimeGroup.style.display = 'block';
            // Default time set to current time plus 5 mins
            const d = new Date();
            d.setMinutes(d.getMinutes() + 5);
            const hours = String(d.getHours()).padStart(2, '0');
            const mins = String(d.getMinutes()).padStart(2, '0');
            elReminderTime.value = `${hours}:${mins}`;
        } else {
            elReminderTimeGroup.style.display = 'none';
        }
    });

    // Create Task Submit
    elFormTask.addEventListener('submit', handleCreateTaskSubmit);

    // Dashboard controls
    elSearchInput.addEventListener('input', (e) => {
        currentSearchQuery = e.target.value.toLowerCase().trim();
        renderDashboard();
    });

    elCategoryFilterBar.addEventListener('click', (e) => {
        const chip = e.target.closest('.filter-chip');
        if (!chip) return;
        
        document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        activeCategoryFilter = chip.getAttribute('data-category');
        renderDashboard();
    });

    // Templates buttons loading
    document.querySelectorAll('.btn-template-apply').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const templateId = e.currentTarget.getAttribute('data-template-id');
            applyProductivityTemplate(templateId);
        });
    });

    // Calendar navigation
    elBtnPrevMonth.addEventListener('click', () => {
        calendarViewedDate.setMonth(calendarViewedDate.getMonth() - 1);
        renderCalendar();
    });

    elBtnNextMonth.addEventListener('click', () => {
        calendarViewedDate.setMonth(calendarViewedDate.getMonth() + 1);
        renderCalendar();
    });

    // Reminders settings listeners
    elBtnRequestNotifications.addEventListener('click', requestNotificationPermission);
    elBtnTestSynth.addEventListener('click', () => {
        playSuccessSynth();
    });
    elBtnTestSpeech.addEventListener('click', () => {
        speakText("AetherTask vocal synthesis is operational and ready to report reminders.");
    });

    // Alarm modal response click options
    elAlarmBtnComplete.addEventListener('click', handleAlarmComplete);
    elAlarmBtnSnooze.addEventListener('click', handleAlarmSnooze);
    elAlarmBtnDismiss.addEventListener('click', handleAlarmDismiss);

    // Emoji Selector options on login page
    document.querySelectorAll('.avatar-emoji-option').forEach(opt => {
        opt.addEventListener('click', (e) => {
            document.querySelectorAll('.avatar-emoji-option').forEach(o => o.classList.remove('active'));
            const clickedOption = e.currentTarget;
            clickedOption.classList.add('active');
            selectedLoginEmoji = clickedOption.getAttribute('data-emoji');
            playSuccessSynth();
        });
    });

    // Login Form Submit setup
    const elLoginForm = document.getElementById('login-setup-form');
    if (elLoginForm) {
        elLoginForm.addEventListener('submit', handleLoginSetupSubmit);
    // Logout button event listener
    const elLogoutBtn = document.getElementById('btn-logout');
    if (elLogoutBtn) {
        elLogoutBtn.addEventListener('click', handleLogout);
    }
    }
}

// Switch Sidebar panel panels
function switchPanel(panelId) {
    currentPanel = panelId;
    
    // Hide all
    elPanelDashboard.classList.remove('active');
    elPanelPlanner.classList.remove('active');
    elPanelTemplates.classList.remove('active');
    elPanelReminders.classList.remove('active');
    
    // Show target
    if (panelId === 'dashboard') {
        elPanelDashboard.classList.add('active');
        renderDashboard();
    } else if (panelId === 'planner') {
        elPanelPlanner.classList.add('active');
        renderCalendar();
        renderAgenda();
    } else if (panelId === 'templates') {
        elPanelTemplates.classList.add('active');
    } else if (panelId === 'reminders') {
        elPanelReminders.classList.add('active');
        renderRemindersPanel();
    }
}

// Live date/time clock updates
function initHeaderClock() {
    const updateTime = () => {
        const now = new Date();
        
        // Dynamic greeting
        const hrs = now.getHours();
        const nickname = safeStorage.getItem('aether-user-name') || 'Achiever';
        let greeting = `Good morning, ${nickname}`;
        if (hrs >= 12 && hrs < 17) greeting = `Good afternoon, ${nickname}`;
        else if (hrs >= 17 && hrs < 22) greeting = `Good evening, ${nickname}`;
        else if (hrs >= 22 || hrs < 5) greeting = `Night mode active, ${nickname}`;
        
        elGreeting.textContent = greeting;
        
        // Beautiful formatting
        const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
        const dateStr = now.toLocaleDateString('en-US', options);
        const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
        
        elDate.innerHTML = `${dateStr} <span style="margin: 0 0.5rem; opacity: 0.5;">|</span> <strong style="color: var(--accent-purple);">${timeStr}</strong>`;
    };
    
    updateTime();
    setInterval(updateTime, 1000);
}

// ==========================================================================
// 2. THEME & SOUND MANAGERS
// ==========================================================================

function initTheme() {
    const cachedTheme = safeStorage.getItem('aether-theme') || 'dark';
    document.documentElement.setAttribute('data-theme', cachedTheme);
    updateThemeIcon(cachedTheme);
}

function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme');
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    
    document.documentElement.setAttribute('data-theme', newTheme);
    safeStorage.setItem('aether-theme', newTheme);
    updateThemeIcon(newTheme);
}

function updateThemeIcon(theme) {
    const isDark = theme === 'dark';
    const iconName = isDark ? 'sun' : 'moon';
    elBtnThemeToggle.innerHTML = `<i data-lucide="${iconName}"></i>`;
    elBtnThemeToggle.title = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    safeCreateIcons();
}

function initSoundSettings() {
    const cachedSound = safeStorage.getItem('aether-sound');
    if (cachedSound !== null) {
        soundEnabled = cachedSound === 'true';
    }
    updateSoundIcon(soundEnabled);
}

function toggleSoundEffects() {
    soundEnabled = !soundEnabled;
    safeStorage.setItem('aether-sound', soundEnabled);
    updateSoundIcon(soundEnabled);
    if (soundEnabled) {
        playSuccessSynth();
    }
}

function updateSoundIcon(enabled) {
    const iconName = enabled ? 'volume-2' : 'volume-x';
    elBtnSoundToggle.innerHTML = `<i data-lucide="${iconName}"></i>`;
    if (enabled) {
        elBtnSoundToggle.classList.add('active');
        elBtnSoundToggle.title = 'Mute Audio System';
    } else {
        elBtnSoundToggle.classList.remove('active');
        elBtnSoundToggle.title = 'Enable Audio System';
    }
    safeCreateIcons();
}

// ==========================================================================
// 3. SYNTHESIZED WEB AUDIO ENGINE
// ==========================================================================

function getAudioContext() {
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioContext.state === 'suspended') {
        audioContext.resume();
    }
    return audioContext;
}

// SUCCESS SOUND (RAPID ASCENDING MAJ ARPEGGIO CHIME)
function playSuccessSynth() {
    if (!soundEnabled) return;
    try {
        const ctx = getAudioContext();
        const now = ctx.currentTime;
        
        const playNote = (freq, startTime, duration) => {
            const osc = ctx.createOscillator();
            const gainNode = ctx.createGain();
            
            osc.connect(gainNode);
            gainNode.connect(ctx.destination);
            
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, startTime);
            
            gainNode.gain.setValueAtTime(0, startTime);
            gainNode.gain.linearRampToValueAtTime(0.18, startTime + 0.03);
            gainNode.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
            
            osc.start(startTime);
            osc.stop(startTime + duration);
        };

        // Rapid C major triad ascending arpeggio chime (premium feedback!)
        playNote(261.63, now, 0.45);        // C4
        playNote(329.63, now + 0.08, 0.45); // E4
        playNote(392.00, now + 0.16, 0.45); // G4
        playNote(523.25, now + 0.24, 0.65); // C5
    } catch (e) {
        console.error("Audio Context blocked or unsupported:", e);
    }
}

// DUAL-CRYSTAL ALARM CHIME
function playAlarmSynthLoop() {
    if (!soundEnabled) return;
    try {
        const ctx = getAudioContext();
        const now = ctx.currentTime;
        
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gainNode = ctx.createGain();
        
        osc1.connect(gainNode);
        osc2.connect(gainNode);
        gainNode.connect(ctx.destination);
        
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(587.33, now); // D5
        
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(880.00, now); // A5
        
        gainNode.gain.setValueAtTime(0, now);
        gainNode.gain.linearRampToValueAtTime(0.15, now + 0.05);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
        
        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 1.0);
        osc2.stop(now + 1.0);
    } catch (e) {
        console.error("Audio synth alarm error:", e);
    }
}

// SPEECH SYNTHESIS ENGINE (TEXT-TO-SPEECH)
function speakText(text) {
    if (!soundEnabled) return;
    if ('speechSynthesis' in window) {
        // Cancel active readings
        window.speechSynthesis.cancel();
        
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.volume = 1.0;
        utterance.rate = 1.0;
        utterance.pitch = 1.05;
        
        // Find default premium English voice if available
        const voices = window.speechSynthesis.getVoices();
        if (voices.length > 0) {
            const prefVoice = voices.find(v => v.lang.includes('en-') && v.name.toLowerCase().includes('google'));
            if (prefVoice) utterance.voice = prefVoice;
        }
        
        window.speechSynthesis.speak(utterance);
    }
}

// ==========================================================================
// 4. TASK STATE MANAGER & PERSISTENCE
// ==========================================================================

async function loadStateFromStorage() {
    const cachedName = safeStorage.getItem('aether-user-name');
    if (cachedName) {
        try {
            const res = await fetch(`/api/tasks?username=${encodeURIComponent(cachedName)}`);
            const data = await res.json();
            if (data.success && Array.isArray(data.tasks)) {
                tasksState = data.tasks;
            } else {
                loadLocalFallback();
            }
        } catch (e) {
            console.error("Backend offline, loading local fallback:", e);
            loadLocalFallback();
        }
    } else {
        loadLocalFallback();
    }
    
    // Ensure tasksState is always an array
    if (!Array.isArray(tasksState)) {
        tasksState = [];
    }
    
    renderDashboard();
    renderCalendar();
    renderAgenda();
    renderRemindersPanel();
}

function loadLocalFallback() {
    const raw = safeStorage.getItem('aether-tasks');
    if (raw) {
        try {
            const parsed = JSON.parse(raw);
            tasksState = Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            console.error("Local storage corruption error:", e);
            tasksState = [];
        }
    } else {
        tasksState = getStarterDefaultTasks();
        saveStateToStorage();
    }
}

async function saveStateToStorage() {
    // Save to localStorage as quick local cache
    safeStorage.setItem('aether-tasks', JSON.stringify(tasksState));
    
    const cachedName = safeStorage.getItem('aether-user-name');
    if (cachedName) {
        try {
            await fetch('/api/tasks', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username: cachedName,
                    tasks: tasksState
                })
            });
        } catch (e) {
            console.error("Failed to sync tasks with backend:", e);
        }
    }
}

function getStarterDefaultTasks() {
    const todayStr = new Date().toISOString().split('T')[0];
    return [
        {
            id: 'init-1',
            title: '🎯 Review goals & plan current weekly sprints',
            desc: 'Use AetherTask to organize assignments, studies, health regimes, and routine trackers.',
            category: 'goals',
            priority: 'high',
            dueDate: todayStr,
            reminderEnabled: true,
            reminderTime: '17:30',
            completed: false,
            reminderTriggered: false,
            subtasks: [
                { id: 'sb-1', title: 'Open template engine dashboard', completed: true },
                { id: 'sb-2', title: 'Experiment with sound chimes', completed: false }
            ]
        },
        {
            id: 'init-2',
            title: '📖 Practice active recall flashcards (Study flow demo)',
            desc: 'Read core sections, summarize concepts, and review active recall answers.',
            category: 'study',
            priority: 'medium',
            dueDate: todayStr,
            reminderEnabled: false,
            reminderTime: '',
            completed: false,
            reminderTriggered: false,
            subtasks: []
        }
    ];
}

// ==========================================================================
// 5. TEMPLATES SYSTEM PREDEFINED CONFIGS
// ==========================================================================

function applyProductivityTemplate(templateId) {
    const todayStr = new Date().toISOString().split('T')[0];
    let templateTasks = [];
    let templateTitle = '';
    
    switch (templateId) {
        case 'study':
            templateTitle = 'Scholar Flow (Study)';
            templateTasks = [
                {
                    title: '📖 Read textbook pages & summarize concepts (45m)',
                    desc: 'Deep focus reading session. Zero distractions. Take active margin notes.',
                    category: 'study',
                    priority: 'high',
                    subtasks: ['Set Pomodoro timer', 'Read assigned pages', 'Jot down core formula formulas']
                },
                {
                    title: '✍️ Summarize & build active recall flashcards',
                    desc: 'Draft 5-10 QA flashcards covering the core principles reviewed today.',
                    category: 'study',
                    priority: 'medium',
                    subtasks: ['Draft questions', 'Log key textbook definitions']
                },
                {
                    title: '🧠 Practice active recall self-test',
                    desc: 'Answer flashcards or do textbook exercises without looking at resources.',
                    category: 'study',
                    priority: 'high',
                    subtasks: ['Attempt 5 self-review test questions', 'Review mistakes']
                },
                {
                    title: '🧪 Review weak topics & search expert tutorials',
                    desc: 'Look up video walkthroughs or peer notes to clear confusing topics.',
                    category: 'study',
                    priority: 'medium',
                    subtasks: ['Search tutorial video for tough topics']
                },
                {
                    title: '📝 Sort desk & outline tomorrow’s focus',
                    desc: 'Prepare the exact textbook and chapter needed for tomorrow.',
                    category: 'study',
                    priority: 'low',
                    subtasks: ['Clear materials off keyboard desk', 'Write next syllabus target']
                }
            ];
            break;

        case 'routine':
            templateTitle = 'Peak Performance (Daily Routine)';
            templateTasks = [
                {
                    title: '🌅 Morning stretching & light workout',
                    desc: 'Re-energize your cardiac and muscle systems with stretching or push-ups.',
                    category: 'routine',
                    priority: 'high',
                    subtasks: ['Drink full water glass', '10-min mobility stretches', '5-min deep breathing box exercise']
                },
                {
                    title: '💧 Hydrate & healthy breakfast assembly',
                    desc: 'Refuel mind and physique with whole foods, protein, and water.',
                    category: 'routine',
                    priority: 'high',
                    subtasks: ['Prepare meals', 'Drink 500ml water']
                },
                {
                    title: '📚 Read 10 pages of growth books',
                    desc: 'Focus on business, psychology, philosophy, or personal growth.',
                    category: 'routine',
                    priority: 'medium',
                    subtasks: ['Highlight core quotes', 'Note 1 actionable idea']
                },
                {
                    title: '🚶 Evening walk & wind-down screen blackout',
                    desc: 'Unplug all tech. Go outside or stretch without screens. Let the optic nerve rest.',
                    category: 'routine',
                    priority: 'medium',
                    subtasks: ['Phone placed on silent dock', '20-min walking routine']
                },
                {
                    title: '📓 Map out tomorrow’s top 3 priority milestones',
                    desc: 'Establish tomorrow’s direction so you hit the desk with instant speed.',
                    category: 'routine',
                    priority: 'low',
                    subtasks: ['List priority 1', 'List priority 2', 'List priority 3']
                }
            ];
            break;

        case 'assignment':
            templateTitle = 'Grade Booster (Assignments)';
            templateTasks = [
                {
                    title: '🔍 Review prompt brief & compile 3 expert sources',
                    desc: 'Examine teacher outlines, citation rules, and search scientific articles.',
                    category: 'assignment',
                    priority: 'high',
                    subtasks: ['Highlight core rubric points', 'Save 3 academic reference links']
                },
                {
                    title: '📐 Draft thesis outline & framework',
                    desc: 'Structure paragraph transitions, arguments, and supporting details.',
                    category: 'assignment',
                    priority: 'medium',
                    subtasks: ['Write core 1-sentence thesis', 'Outline introduction and 3 core headers']
                },
                {
                    title: '✍️ Draft intro & body argument paragraphs',
                    desc: 'Write continuous content. Avoid self-editing during the draft session.',
                    category: 'assignment',
                    priority: 'high',
                    subtasks: ['Write draft intro', 'Write draft body points']
                },
                {
                    title: '📊 Assemble bibliography citations & run spelling check',
                    desc: 'Ensure APA/MLA format accuracy. Check transition sentences.',
                    category: 'assignment',
                    priority: 'medium',
                    subtasks: ['Validate citations generator details', 'Run spelling checks']
                },
                {
                    title: '📤 Final proofread & upload PDF portal',
                    desc: 'Review file formatting layout and officially submit the assignment.',
                    category: 'assignment',
                    priority: 'high',
                    subtasks: ['Read final thesis text aloud', 'Submit to student portal']
                }
            ];
            break;

        case 'goals':
            templateTitle = 'Milestone Architect (Goal Plan)';
            templateTasks = [
                {
                    title: '🎯 Formulate SMART Target & Motivation "Why"',
                    desc: 'Set targets that are Measurable, Time-bound, and explain personal motivations.',
                    category: 'goals',
                    priority: 'high',
                    subtasks: ['Write measurable metrics', 'Detail the core internal personal why']
                },
                {
                    title: '🗺️ Segment goal into 4 major sub-milestones',
                    desc: 'Break deep goals into actionable chunks to prevent planning overload.',
                    category: 'goals',
                    priority: 'high',
                    subtasks: ['Milestone 1 checkpoint', 'Milestone 2 checkpoint', 'Milestone 3 checkpoint', 'Milestone 4 checkpoint']
                },
                {
                    title: '🗓️ Block calendar for Sunday metric review',
                    desc: 'Carve out a fixed 15-minute weekly session to audit metrics progress.',
                    category: 'goals',
                    priority: 'medium',
                    subtasks: ['Schedule invite block']
                },
                {
                    title: '🤝 Share targets with accountability partner',
                    desc: 'Let a colleague or close friend track progress with you.',
                    category: 'goals',
                    priority: 'low',
                    subtasks: ['Message goal summary']
                },
                {
                    title: '🏆 Detail milestone celebrations & rewards',
                    desc: 'Define minor and major rewards to incentivize completing targets.',
                    category: 'goals',
                    priority: 'medium',
                    subtasks: ['Specify minor win reward details']
                }
            ];
            break;

        case 'health':
            templateTitle = 'Vitality Blueprint (Health & Wellness)';
            templateTasks = [
                {
                    title: '🧘 10m deep guided breathbox relaxation',
                    desc: 'Quiet the mind and lower adrenaline. Use box breathing cycles.',
                    category: 'health',
                    priority: 'high',
                    subtasks: ['Find tranquil cushion chair', 'Execute 4s cycles']
                },
                {
                    title: '🏋️ 45m workout / power yoga flow',
                    desc: 'Dedicate time to muscular energy and cardio circulation.',
                    category: 'health',
                    priority: 'high',
                    subtasks: ['Gather gear', 'Execute training routing', 'Perform cooldown stretching']
                },
                {
                    title: '🥗 Prep dynamic nutrient-rich whole foods lunch',
                    desc: 'Integrate deep green vegetables, healthy fats, and high proteins.',
                    category: 'health',
                    priority: 'medium',
                    subtasks: ['Chop fresh vegetables', 'Pack wellness water flask']
                },
                {
                    title: '🚫 Turn off device screens 30m before sleep',
                    desc: 'Protect sleep sleep cycles by shutting off digital blue screens.',
                    category: 'health',
                    priority: 'medium',
                    subtasks: ['Shutdown TV screens', 'Place phone on far charger desk']
                },
                {
                    title: '😴 Optimize sleep chamber layout',
                    desc: 'Prepare high-quality sleep patterns with cool rooms and blackouts.',
                    category: 'health',
                    priority: 'high',
                    subtasks: ['Lower thermostat', 'Draw blackout curtains']
                }
            ];
            break;
    }

    // Convert template tasks into active objects
    const newTasks = templateTasks.map((t, idx) => {
        // Space reminder times out for demo
        let hasReminder = false;
        let rTime = '';
        if (idx === 0) {
            hasReminder = true;
            const d = new Date();
            d.setMinutes(d.getMinutes() + 15);
            rTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        }

        return {
            id: `template-${templateId}-${Date.now()}-${idx}`,
            title: t.title,
            desc: t.desc,
            category: t.category,
            priority: t.priority,
            dueDate: todayStr,
            reminderEnabled: hasReminder,
            reminderTime: rTime,
            completed: false,
            reminderTriggered: false,
            subtasks: t.subtasks.map((st, sidx) => ({
                id: `st-template-${Date.now()}-${idx}-${sidx}`,
                title: st,
                completed: false
            }))
        };
    });

    // Append tasks
    tasksState = [...tasksState, ...newTasks];
    saveStateToStorage();
    
    // Success effects
    playSuccessSynth();
    showNotification("Template Loaded!", `Loaded tasks for ${templateTitle} into your agenda.`);
    
    // Return to dashboard and display
    switchPanel('dashboard');
    triggerTaskConfetti(document.querySelector('.sidebar'));
}

// ==========================================================================
// 6. DASHBOARD & TASKS FEED RENDERER
// ==========================================================================

function renderDashboard() {
    if (currentPanel !== 'dashboard') return;
    
    // Clear list
    elTasksListRoot.innerHTML = '';
    
    // Filter State
    let filtered = tasksState.filter(task => {
        const matchesCategory = activeCategoryFilter === 'all' || task.category === activeCategoryFilter;
        const matchesSearch = (task.title ? task.title.toLowerCase() : '').includes(currentSearchQuery) || 
                              (task.desc ? task.desc.toLowerCase() : '').includes(currentSearchQuery) ||
                              (task.category ? task.category.toLowerCase() : '').includes(currentSearchQuery);
        return matchesCategory && matchesSearch;
    });

    // Sorting: Completed goes to bottom, high priority stays top
    filtered.sort((a, b) => {
        if (a.completed !== b.completed) {
            return a.completed ? 1 : -1;
        }
        // High priority first
        const prioritiesMap = { high: 3, medium: 2, low: 1 };
        return (prioritiesMap[b.priority] || 0) - (prioritiesMap[a.priority] || 0);
    });

    // Empty state
    if (filtered.length === 0) {
        elTasksListRoot.innerHTML = `
            <div class="empty-state">
                <i data-lucide="sparkles"></i>
                <div class="empty-state-title">No tasks in current filter!</div>
                <div class="empty-state-desc">Try clearing search text, changing categories, or adding a new task card!</div>
            </div>
        `;
        safeCreateIcons();
        updateStats();
        return;
    }

    // Render Cards
    filtered.forEach(task => {
        const taskCard = createTaskCardHTML(task);
        elTasksListRoot.appendChild(taskCard);
    });

    // Initialize newly created vector icons
    safeCreateIcons();
    updateStats();
}

function createTaskCardHTML(task) {
    const card = document.createElement('div');
    card.className = `glass-card task-item priority-${task.priority} ${task.completed ? 'completed' : ''}`;
    card.setAttribute('data-id', task.id);

    // Calculate subtasks progression
    const totalSubtasks = task.subtasks.length;
    const completedSubtasks = task.subtasks.filter(s => s.completed).length;
    const progressPct = totalSubtasks > 0 ? Math.round((completedSubtasks / totalSubtasks) * 100) : 0;

    // Build subtask elements
    let subtasksHTML = '';
    if (totalSubtasks > 0) {
        subtasksHTML = `
            <div class="subtasks-wrapper">
                <div class="subtasks-header">
                    <span>Checklist Progression</span>
                    <span>${completedSubtasks}/${totalSubtasks} (${progressPct}%)</span>
                </div>
                <div class="subtasks-progress-bar">
                    <div class="subtasks-progress-fill" style="width: ${progressPct}%"></div>
                </div>
                <div class="subtask-list">
                    ${task.subtasks.map(st => `
                        <div class="subtask-item ${st.completed ? 'completed' : ''}">
                            <input type="checkbox" class="subtask-checkbox-toggle" data-task-id="${task.id}" data-subtask-id="${st.id}" ${st.completed ? 'checked' : ''}>
                            <span>${escapeHTML(st.title)}</span>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }

    // Build alarm/reminder status
    let reminderHTML = '';
    if (task.reminderEnabled && task.reminderTime) {
        const isTriggered = task.reminderTriggered;
        reminderHTML = `
            <span class="task-time-stamp ${isTriggered ? '' : 'alarm-active'}">
                <i data-lucide="alarm-clock"></i>
                Reminder Alarm set for: ${task.reminderTime} ${task.dueDate ? `on ${task.dueDate}` : ''}
            </span>
        `;
    } else if (task.dueDate) {
        reminderHTML = `
            <span class="task-time-stamp">
                <i data-lucide="calendar"></i>
                Due date: ${task.dueDate}
            </span>
        `;
    }

    // Card structure
    card.innerHTML = `
        <div class="task-main-row">
            <label class="checkbox-container">
                <input type="checkbox" class="task-completion-toggle" ${task.completed ? 'checked' : ''}>
                <span class="checkmark"></span>
            </label>
            
            <div class="task-content">
                <h3 class="task-title-text">${escapeHTML(task.title)}</h3>
                ${task.desc ? `<p class="task-desc-text">${escapeHTML(task.desc)}</p>` : ''}
                
                <div class="task-meta-row">
                    <span class="badge badge-priority ${task.priority}">${task.priority} Priority</span>
                    <span class="badge badge-tag">${task.category.toUpperCase()}</span>
                    ${reminderHTML}
                </div>
                
                ${subtasksHTML}
            </div>

            <div class="task-actions">
                <button class="action-icon tts" title="Vocal Read Aloud (TTS)" onclick="vocalizeTaskCard('${task.id}')">
                    <i data-lucide="volume-2"></i>
                </button>
                <button class="action-icon delete" title="Delete Task" onclick="deleteTaskItem('${task.id}')">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>
        </div>
    `;

    // Attach local Card listeners
    // 1. Task Completion Toggle
    const toggle = card.querySelector('.task-completion-toggle');
    toggle.addEventListener('change', (e) => {
        toggleTaskCompletion(task.id, e.target.checked, card);
    });

    // 2. Subtasks completion checkbox clicks
    card.querySelectorAll('.subtask-checkbox-toggle').forEach(chk => {
        chk.addEventListener('change', (e) => {
            const taskId = e.target.getAttribute('data-task-id');
            const subtaskId = e.target.getAttribute('data-subtask-id');
            toggleSubtaskCompletion(taskId, subtaskId, e.target.checked);
        });
    });

    return card;
}

// Stats Widget Recalculation
function updateStats() {
    const total = tasksState.length;
    const completed = tasksState.filter(t => t.completed).length;
    const active = total - completed;
    const urgent = tasksState.filter(t => !t.completed && t.priority === 'high').length;
    const reminders = tasksState.filter(t => !t.completed && t.reminderEnabled).length;
    
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

    // Update Counts
    elStatsTotalActive.textContent = active;
    elStatsCompletionRate.textContent = `${rate}%`;
    elStatsHighPriority.textContent = urgent;
    elStatsActiveReminders.textContent = reminders;

    // Inject custom radial SVG circle loader in header widgets dynamically if needed
    // In our index.html layout, the stats grid has linear percentages. This is highly responsive.
}

// Task Action Methods
function toggleTaskCompletion(id, completed, cardElement) {
    const idx = tasksState.findIndex(t => t.id === id);
    if (idx === -1) return;

    tasksState[idx].completed = completed;
    
    // If complete, trigger sounds + confetti sparkle
    if (completed) {
        tasksState[idx].reminderTriggered = true; // Block active alarms once completed
        playSuccessSynth();
        triggerTaskConfetti(cardElement);
    } else {
        // If unchecking, reset reminder trigger flags so alerts can fire again if timeline fits
        tasksState[idx].reminderTriggered = false;
    }
    
    saveStateToStorage();
    setTimeout(() => {
        renderDashboard();
        renderCalendar();
        renderAgenda();
        renderRemindersPanel();
    }, 400); // Small delay to let animations complete
}

function toggleSubtaskCompletion(taskId, subtaskId, completed) {
    const tIdx = tasksState.findIndex(t => t.id === taskId);
    if (tIdx === -1) return;

    const sIdx = tasksState[tIdx].subtasks.findIndex(s => s.id === subtaskId);
    if (sIdx === -1) return;

    tasksState[tIdx].subtasks[sIdx].completed = completed;
    saveStateToStorage();
    
    if (completed) playSuccessSynth();

    // Re-render
    renderDashboard();
    renderAgenda();
}

function deleteTaskItem(id) {
    tasksState = tasksState.filter(t => t.id !== id);
    saveStateToStorage();
    playSuccessSynth();
    
    renderDashboard();
    renderCalendar();
    renderAgenda();
    renderRemindersPanel();
}

function vocalizeTaskCard(id) {
    const task = tasksState.find(t => t.id === id);
    if (!task) return;
    
    let checklistStatus = "";
    if (task.subtasks.length > 0) {
        const done = task.subtasks.filter(s => s.completed).length;
        checklistStatus = `. Checklist progress: ${done} out of ${task.subtasks.length} completed.`;
    }
    
    const readString = `Task name: ${task.title}. Priority ${task.priority}. ${task.desc || ""}${checklistStatus}`;
    speakText(readString);
}

// Sparkle Particle CSS Confetti
function triggerTaskConfetti(element) {
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const count = 25;
    
    const colors = ['#7c3aed', '#0d9488', '#3b82f6', '#10b981', '#f43f5e', '#fbbf24'];

    for (let i = 0; i < count; i++) {
        const particle = document.createElement('div');
        particle.className = 'sparkle';
        
        // Random layout
        const pSize = Math.random() * 6 + 4;
        particle.style.width = `${pSize}px`;
        particle.style.height = `${pSize}px`;
        particle.style.background = colors[Math.floor(Math.random() * colors.length)];
        
        // Start position in center of checkbox
        particle.style.left = `${rect.left + rect.width / 2}px`;
        particle.style.top = `${rect.top + rect.height / 2}px`;
        
        // Set dynamic vector directions for CSS keyframes
        const angle = Math.random() * Math.PI * 2;
        const velocity = Math.random() * 120 + 40;
        const xDist = Math.cos(angle) * velocity;
        const yDist = Math.sin(angle) * velocity;
        
        particle.style.setProperty('--x', `${xDist}px`);
        particle.style.setProperty('--y', `${yDist}px`);
        
        document.body.appendChild(particle);
        
        // Clean up
        particle.addEventListener('animationend', () => {
            particle.remove();
        });
    }
}

// ==========================================================================
// 7. TASK CREATOR FORM SUBMIT HANDLERS
// ==========================================================================

function addSubtaskChip() {
    const val = elInputSubtask.value.trim();
    if (!val) return;

    const subtaskObj = {
        id: `st-temp-${Date.now()}-${Math.random()}`,
        title: val,
        completed: false
    };

    formSubtasks.push(subtaskObj);
    elInputSubtask.value = '';
    
    renderFormSubtaskChips();
    playSuccessSynth();
}

function renderFormSubtaskChips() {
    elSubtaskChipsContainer.innerHTML = '';
    
    formSubtasks.forEach(st => {
        const chip = document.createElement('div');
        chip.className = 'subtask-builder-chip';
        chip.innerHTML = `
            <span>${escapeHTML(st.title)}</span>
            <i data-lucide="x" onclick="removeFormSubtaskChip('${st.id}')"></i>
        `;
        elSubtaskChipsContainer.appendChild(chip);
    });
    
    safeCreateIcons();
}

function removeFormSubtaskChip(id) {
    formSubtasks = formSubtasks.filter(st => st.id !== id);
    renderFormSubtaskChips();
}

function handleCreateTaskSubmit(e) {
    e.preventDefault();

    const title = elInputTitle.value.trim();
    const desc = elInputDesc.value.trim();
    const category = elInputCategory.value;
    const dueDate = elInputDueDate.value; // YYYY-MM-DD
    const priority = selectedFormPriority;
    const reminderEnabled = elReminderToggle.checked;
    const reminderTime = reminderEnabled ? elReminderTime.value : '';

    if (!title) return;

    const newTask = {
        id: `task-${Date.now()}`,
        title,
        desc,
        category,
        priority,
        dueDate,
        reminderEnabled,
        reminderTime,
        completed: false,
        reminderTriggered: false,
        subtasks: [...formSubtasks]
    };

    // Save
    tasksState.push(newTask);
    saveStateToStorage();

    // Reset Form fields
    elFormTask.reset();
    formSubtasks = [];
    elSubtaskChipsContainer.innerHTML = '';
    elReminderTimeGroup.style.display = 'none';
    elReminderToggle.checked = false;
    selectedFormPriority = 'low';
    elInputPriority.forEach(o => o.classList.remove('active'));
    document.querySelector('.priority-option.low-opt').classList.add('active');
    
    // Set default date back to today
    const todayStr = new Date().toISOString().split('T')[0];
    elInputDueDate.value = todayStr;

    // Audio & Particle successes
    playSuccessSynth();
    triggerTaskConfetti(document.getElementById('btn-submit-task'));

    // Re-render
    renderDashboard();
    renderCalendar();
    renderAgenda();
    renderRemindersPanel();

    showNotification("Task Created", `Successfully added "${title}" to your list.`);
}

// ==========================================================================
// 8. INTERACTIVE CALENDAR ENGINE
// ==========================================================================

function renderCalendar() {
    if (currentPanel !== 'planner') return;

    const viewedYear = calendarViewedDate.getFullYear();
    const viewedMonth = calendarViewedDate.getMonth();

    // Set header month year
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    elCalMonthYearLabel.textContent = `${monthNames[viewedMonth]} ${viewedYear}`;

    // Clear calendar grid elements (except weekdays)
    const chips = elCalGridRoot.querySelectorAll('.calendar-day, .calendar-weekday');
    chips.forEach(c => {
        if (!c.classList.contains('calendar-weekday')) {
            c.remove();
        }
    });

    // Get calendar math metrics
    const firstDayIndex = new Date(viewedYear, viewedMonth, 1).getDay(); // Day of week (0-6)
    const totalDays = new Date(viewedYear, viewedMonth + 1, 0).getDate();
    const prevMonthTotalDays = new Date(viewedYear, viewedMonth, 0).getDate();

    const today = new Date();

    // Render Filler Days of Previous Month
    for (let i = firstDayIndex - 1; i >= 0; i--) {
        const dayVal = prevMonthTotalDays - i;
        const dayDiv = createCalendarDayElement(dayVal, true, viewedYear, viewedMonth - 1);
        elCalGridRoot.appendChild(dayDiv);
    }

    // Render Active Current Month Days
    for (let i = 1; i <= totalDays; i++) {
        const isToday = viewedYear === today.getFullYear() && 
                        viewedMonth === today.getMonth() && 
                        i === today.getDate();
        
        const dayDiv = createCalendarDayElement(i, false, viewedYear, viewedMonth, isToday);
        elCalGridRoot.appendChild(dayDiv);
    }

    // Render Filler Days of Next Month to make clean grid
    const totalGridCells = 42; // standard 6-row calendar
    const filledCells = firstDayIndex + totalDays;
    const remainingFiller = totalGridCells - filledCells;
    
    for (let i = 1; i <= remainingFiller; i++) {
        const dayDiv = createCalendarDayElement(i, true, viewedYear, viewedMonth + 1);
        elCalGridRoot.appendChild(dayDiv);
    }
}

function createCalendarDayElement(dayNum, isOtherMonth, year, month, isToday = false) {
    const dayDiv = document.createElement('div');
    dayDiv.className = `calendar-day ${isOtherMonth ? 'other-month' : ''} ${isToday ? 'today' : ''}`;
    dayDiv.innerHTML = `<span style="z-index: 2;">${dayNum}</span>`;

    // Construct precise date string for task searching: YYYY-MM-DD
    const targetDate = new Date(year, month, dayNum);
    const dateStr = targetDate.toISOString().split('T')[0];
    
    // Highlight if selected
    const selectedDateStr = calendarSelectedDate.toISOString().split('T')[0];
    if (dateStr === selectedDateStr) {
        dayDiv.classList.add('selected');
    }

    // Query active tasks due on this date for category dot reminders
    const dayTasks = tasksState.filter(t => t.dueDate === dateStr && !t.completed);
    if (dayTasks.length > 0) {
        const dotsRow = document.createElement('div');
        dotsRow.className = 'calendar-day-dots';
        
        // Show up to 3 priority colored dots on this calendar cell
        const sortedDayTasks = dayTasks.sort((a, b) => {
            const prioritiesMap = { high: 3, medium: 2, low: 1 };
            return prioritiesMap[b.priority] - prioritiesMap[a.priority];
        });
        
        sortedDayTasks.slice(0, 3).forEach(task => {
            const dot = document.createElement('span');
            dot.className = `calendar-dot ${task.priority}`;
            dotsRow.appendChild(dot);
        });
        
        dayDiv.appendChild(dotsRow);
    }

    // Add Date Click Event
    dayDiv.addEventListener('click', () => {
        calendarSelectedDate = targetDate;
        
        // Update selected class
        document.querySelectorAll('.calendar-day').forEach(d => d.classList.remove('selected'));
        dayDiv.classList.add('selected');
        
        playSuccessSynth();
        renderAgenda();
    });

    return dayDiv;
}

// Render Agenda for Selected Day
function renderAgenda() {
    const selectedDateStr = calendarSelectedDate.toISOString().split('T')[0];
    
    // Set Header
    const options = { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' };
    const labelStr = calendarSelectedDate.toLocaleDateString('en-US', options);
    elAgendaDateLabel.innerHTML = `<i data-lucide="list-todo" style="color: var(--accent-teal);"></i> Agenda for ${labelStr}`;
    
    elAgendaTasksRoot.innerHTML = '';

    // Filter tasks State
    const dayTasks = tasksState.filter(task => task.dueDate === selectedDateStr);
    
    if (dayTasks.length === 0) {
        elAgendaTasksRoot.innerHTML = `
            <div class="empty-state">
                <i data-lucide="calendar-check"></i>
                <div class="empty-state-title">No scheduled tasks</div>
                <div class="empty-state-desc">You are free! No tasks due on this calendar date. Add a task on the dashboard for this date.</div>
            </div>
        `;
        safeCreateIcons();
        return;
    }

    // Render cards
    dayTasks.forEach(task => {
        const card = createTaskCardHTML(task);
        elAgendaTasksRoot.appendChild(card);
    });

    safeCreateIcons();
}

// ==========================================================================
// 9. REMINDERS DAEMON ENGINE (BACKGROUND TIMER & NOTIFIER)
// ==========================================================================

function checkRemindersDaemon() {
    const now = new Date();
    const currentHours = String(now.getHours()).padStart(2, '0');
    const currentMins = String(now.getMinutes()).padStart(2, '0');
    const currentTimeStr = `${currentHours}:${currentMins}`;
    const todayDateStr = now.toISOString().split('T')[0];

    tasksState.forEach(task => {
        // Condition: Not completed, has active reminder enabled, time matches, and alarm hasn't fired yet
        if (!task.completed && 
            task.reminderEnabled && 
            task.dueDate === todayDateStr &&
            task.reminderTime === currentTimeStr && 
            !task.reminderTriggered) {
                
                // Fire Alarm!
                triggerAlarmOverlay(task);
        }
    });
}

function triggerAlarmOverlay(task) {
    // 1. Mark reminder triggered so it doesn't loop fire
    task.reminderTriggered = true;
    saveStateToStorage();

    // 2. Set alarm context
    activeAlarmTaskId = task.id;

    // 3. Update Modal UI
    elAlarmTaskTitleLabel.textContent = task.title;
    elAlarmTaskDescLabel.textContent = task.desc || "Ready to execute. Accomplish this target now!";
    elAlarmOverlayRoot.classList.add('active');

    // 4. Play Audio Synth Loop alarm chime
    playAlarmSynthLoop(); // instantly
    alarmAudioInterval = setInterval(playAlarmSynthLoop, 1500);

    // 5. TTS Vocal Alarm
    const announcementText = `Attention Achiever. This is a reminder to work on your task: ${task.title}.`;
    speakText(announcementText);

    // 6. Native Desktop background notification
    showNotification("Task Reminder Alarm!", `Time to work on: ${task.title}`);

    // Update panels to keep synchronization
    renderDashboard();
    renderRemindersPanel();
}

// Alarm Modal Option: Complete Task
function handleAlarmComplete() {
    if (!activeAlarmTaskId) return;

    const taskIndex = tasksState.findIndex(t => t.id === activeAlarmTaskId);
    if (taskIndex !== -1) {
        tasksState[taskIndex].completed = true;
        tasksState[taskIndex].reminderTriggered = true;
        saveStateToStorage();
    }

    closeAlarmEngine();
    
    // Play arpeggio sound and float spark particles
    playSuccessSynth();
    triggerTaskConfetti(elGreeting);

    renderDashboard();
    renderCalendar();
    renderAgenda();
    renderRemindersPanel();
}

// Alarm Modal Option: Snooze alarm for 5 mins
function handleAlarmSnooze() {
    if (!activeAlarmTaskId) return;

    const taskIndex = tasksState.findIndex(t => t.id === activeAlarmTaskId);
    if (taskIndex !== -1) {
        const now = new Date();
        now.setMinutes(now.getMinutes() + 5); // Add 5 minutes
        
        const snoozedHours = String(now.getHours()).padStart(2, '0');
        const snoozedMins = String(now.getMinutes()).padStart(2, '0');
        
        tasksState[taskIndex].reminderTime = `${snoozedHours}:${snoozedMins}`;
        tasksState[taskIndex].reminderTriggered = false; // Reset trigger state!
        
        saveStateToStorage();
        showNotification("Alarm Snoozed", `Alarm rescheduled to ${snoozedHours}:${snoozedMins}.`);
    }

    closeAlarmEngine();
    playSuccessSynth();

    renderDashboard();
    renderCalendar();
    renderAgenda();
    renderRemindersPanel();
}

// Alarm Modal Option: Dismiss alarm
function handleAlarmDismiss() {
    // Closes alarm, leaves task pending, does not schedule snooze. Fired reminderTriggered state blocks repeating alarms.
    closeAlarmEngine();
    playSuccessSynth();

    renderDashboard();
    renderCalendar();
    renderAgenda();
    renderRemindersPanel();
}

function closeAlarmEngine() {
    // Hide overlay
    elAlarmOverlayRoot.classList.remove('active');

    // Stop synthesized audio loop
    if (alarmAudioInterval) {
        clearInterval(alarmAudioInterval);
        alarmAudioInterval = null;
    }

    // Stop voice synthesis
    if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
    }

    activeAlarmTaskId = null;
}

// ==========================================================================
// 10. REMINDERS SCHEDULER PANEL & NOTIFICATIONS HANDLERS
// ==========================================================================

function renderRemindersPanel() {
    if (currentPanel !== 'reminders') return;

    elRemindersListRoot.innerHTML = '';
    
    // Select upcoming scheduled alarms that are not completed
    const futureReminders = tasksState.filter(task => task.reminderEnabled && !task.completed);
    
    if (futureReminders.length === 0) {
        elRemindersListRoot.innerHTML = `
            <div class="empty-state">
                <i data-lucide="bell-off"></i>
                <div class="empty-state-title">No scheduled alarms</div>
                <div class="empty-state-desc">You are clear! Add scheduled reminders in the creation form on the dashboard to view them here.</div>
            </div>
        `;
        safeCreateIcons();
        return;
    }

    // Sort by chronological due date + time
    futureReminders.sort((a, b) => {
        const timeA = `${a.dueDate}T${a.reminderTime}`;
        const timeB = `${b.dueDate}T${b.reminderTime}`;
        return timeA.localeCompare(timeB);
    });

    futureReminders.forEach(task => {
        const item = document.createElement('div');
        item.className = 'glass-card stat-widget';
        item.style.padding = '1rem 1.25rem';
        item.style.borderLeft = `5px solid var(--priority-${task.priority})`;
        
        item.innerHTML = `
            <div class="stat-icon" style="background: var(--accent-purple-gradient);">
                <i data-lucide="alarm-clock"></i>
            </div>
            <div class="stat-info" style="flex-grow: 1;">
                <span class="stat-value" style="font-size: 1.1rem; font-weight: 700;">${escapeHTML(task.title)}</span>
                <span class="stat-label" style="font-size: 0.75rem; text-transform: none;">Scheduled Alarm: <strong>${task.reminderTime}</strong> on ${task.dueDate}</span>
            </div>
            <button class="action-icon delete" title="Cancel Reminder Alarm" onclick="disableTaskReminderAlarm('${task.id}')">
                <i data-lucide="bell-off"></i>
            </button>
        `;
        elRemindersListRoot.appendChild(item);
    });

    safeCreateIcons();
}

function disableTaskReminderAlarm(taskId) {
    const idx = tasksState.findIndex(t => t.id === taskId);
    if (idx === -1) return;

    tasksState[idx].reminderEnabled = false;
    tasksState[idx].reminderTime = '';
    saveStateToStorage();
    playSuccessSynth();

    renderRemindersPanel();
    renderDashboard();
}

// Request permissions for background notifications
function requestNotificationPermission() {
    if ('Notification' in window) {
        Notification.requestPermission().then(permission => {
            if (permission === 'granted') {
                playSuccessSynth();
                showNotification("Access Granted!", "AetherTask background notifications are now active.");
            }
        });
    }
}

// Send standard HTML Notification
function showNotification(title, body) {
    if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, {
            body: body,
            icon: 'https://cdn-icons-png.flaticon.com/512/3652/3652191.png'
        });
    }
}

// ==========================================================================
// HELPER UTILITIES
// ==========================================================================

function escapeHTML(str) {
    return str.replace(/[&<>'"]/g, 
        tag => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;'
        }[tag] || tag)
    );
}

// ==========================================================================
// LOGIN PROFILE & INSPIRATIONAL ROTATING QUOTES ENGINE
// ==========================================================================
let selectedLoginEmoji = '🚀';
let quoteTimerId = null;
let currentQuoteIndex = 0;

const studyQuotes = [
    { text: "Success is the sum of small efforts, repeated day in and day out.", author: "Robert Collier" },
    { text: "The expert in anything was once a beginner.", author: "Helen Hayes" },
    { text: "Focus on being productive instead of busy.", author: "Tim Ferriss" },
    { text: "Learning is the only thing the mind never exhausts, never fears, and never regrets.", author: "Leonardo da Vinci" },
    { text: "Today a reader, tomorrow a leader.", author: "Margaret Fuller" },
    { text: "It always seems impossible until it's done.", author: "Nelson Mandela" },
    { text: "Live as if you were to die tomorrow. Learn as if you were to live forever.", author: "Mahatma Gandhi" },
    { text: "Your mind is for having ideas, not holding them.", author: "David Allen" },
    { text: "The beautiful thing about learning is that no one can take it away from you.", author: "B.B. King" },
    { text: "There are no shortcuts to any place worth going.", author: "Beverly Sills" }
];

function checkLoginProfileInit() {
    const elLoginOverlay = document.getElementById('login-screen-root');
    const cachedName = safeStorage.getItem('aether-user-name');
    
    if (cachedName) {
        if (elLoginOverlay) {
            elLoginOverlay.classList.remove('active');
            elLoginOverlay.style.display = 'none';
        }
        loadUserProfileData();
    } else {
        if (elLoginOverlay) elLoginOverlay.classList.add('active');
        const elNameInput = document.getElementById('login-username');
        if (elNameInput) elNameInput.value = 'Achiever';
        initQuotesRotatorSystem();
    }
}

function loadUserProfileData() {
    const username = safeStorage.getItem('aether-user-name') || 'Achiever';
    const avatar = safeStorage.getItem('aether-user-avatar') || '🚀';
    
    // Inject username to sidebar
    const sidebarUsername = document.querySelector('.sidebar .user-name');
    if (sidebarUsername) sidebarUsername.textContent = username;
    
    // Inject avatar
    const sidebarAvatar = document.querySelector('.sidebar .avatar');
    if (sidebarAvatar) {
        sidebarAvatar.textContent = avatar;
        sidebarAvatar.style.background = "linear-gradient(135deg, var(--accent-purple), var(--accent-teal))";
    }
}

function initQuotesRotatorSystem() {
    const elQuoteText = document.getElementById('rotating-quote-text');
    const elQuoteAuthor = document.getElementById('rotating-quote-author');
    const elDotsContainer = document.getElementById('quote-dots-container');
    
    if (!elQuoteText || !elQuoteAuthor || !elDotsContainer) return;
    
    // Clear and build dots
    elDotsContainer.innerHTML = '';
    studyQuotes.forEach((_, idx) => {
        const dot = document.createElement('span');
        dot.className = `quote-dot ${idx === 0 ? 'active' : ''}`;
        dot.addEventListener('click', () => {
            jumpToQuoteIndex(idx);
        });
        elDotsContainer.appendChild(dot);
    });
    
    currentQuoteIndex = 0;
    showQuoteAtIndex(0);
    
    // Start automated timer every 6 seconds
    if (quoteTimerId) clearInterval(quoteTimerId);
    quoteTimerId = setInterval(() => {
        const nextIdx = (currentQuoteIndex + 1) % studyQuotes.length;
        showQuoteAtIndex(nextIdx);
    }, 6000);
}

function showQuoteAtIndex(index) {
    const elQuoteText = document.getElementById('rotating-quote-text');
    const elQuoteAuthor = document.getElementById('rotating-quote-author');
    const dots = document.querySelectorAll('.quote-dot');
    
    if (!elQuoteText || !elQuoteAuthor) return;
    
    currentQuoteIndex = index;
    
    // Add transition out classes
    elQuoteText.classList.add('fade-out');
    elQuoteAuthor.classList.add('fade-out');
    
    setTimeout(() => {
        // Change text content
        elQuoteText.textContent = `"${studyQuotes[index].text}"`;
        elQuoteAuthor.textContent = `— ${studyQuotes[index].author}`;
        
        // Update dots indicators active classes
        dots.forEach((d, didx) => {
            if (didx === index) d.classList.add('active');
            else d.classList.remove('active');
        });
        
        // Add transition in classes
        elQuoteText.classList.remove('fade-out');
        elQuoteText.classList.add('fade-in');
        elQuoteAuthor.classList.remove('fade-out');
        elQuoteAuthor.classList.add('fade-in');
        
        // Clean transition in classes after completion
        setTimeout(() => {
            elQuoteText.classList.remove('fade-in');
            elQuoteAuthor.classList.remove('fade-in');
        }, 400);
        
    }, 400);
}

function jumpToQuoteIndex(index) {
    showQuoteAtIndex(index);
    // Restart automatic interval
    if (quoteTimerId) {
        clearInterval(quoteTimerId);
        quoteTimerId = setInterval(() => {
            const nextIdx = (currentQuoteIndex + 1) % studyQuotes.length;
            showQuoteAtIndex(nextIdx);
        }, 6000);
    }
}

async function handleLoginSetupSubmit(e) {
    e.preventDefault();
    
    const elNameInput = document.getElementById('login-username');
    if (!elNameInput) return;
    
    let nameVal = elNameInput.value.trim();
    if (!nameVal) {
        nameVal = 'Achiever';
        elNameInput.value = 'Achiever';
    }
    
    try {
        // Authenticate login on backend
        const res = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: nameVal,
                avatar: selectedLoginEmoji
            })
        });
        const data = await res.json();
        if (!data.success) {
            console.warn("Backend auth failed, continuing with local profile...", data.error);
        }
    } catch (e) {
        console.warn("Backend offline during login, continuing with local profile...", e);
    }
    
    // Persist profile locally
    safeStorage.setItem('aether-user-name', nameVal);
    safeStorage.setItem('aether-user-avatar', selectedLoginEmoji);
    
    // Fetch tasks from server for this new user
    await loadStateFromStorage();
    
    // Animate out overlay
    const elLoginOverlay = document.getElementById('login-screen-root');
    if (elLoginOverlay) {
        elLoginOverlay.style.opacity = '0';
        elLoginOverlay.style.pointerEvents = 'none';
        setTimeout(() => {
            elLoginOverlay.classList.remove('active');
            elLoginOverlay.style.display = 'none';
        }, 600);
    }
    
    // Clear quotes timer loop
    if (quoteTimerId) {
        clearInterval(quoteTimerId);
        quoteTimerId = null;
    }
    
    // Render profile details
    loadUserProfileData();
    
    // Play arpeggio chiming success sound
    playSuccessSynth();
    
    // celebrate with confetti sparkles!
    const sidebarAvatar = document.querySelector('.sidebar .avatar');
    triggerTaskConfetti(sidebarAvatar || document.body);
    
    // Trigger localized dashboard greeting redraw
    renderDashboard();
    
    // Speak welcoming guidelines
    speakText(`Welcome, ${nameVal}, to AetherTask. Your backend synchronization is active.`);
}

// --------------------------------------------------------------------------
// LOGOUT HANDLER
// --------------------------------------------------------------------------
// --------------------------------------------------------------------------
// LOGOUT HANDLER
// --------------------------------------------------------------------------
function handleLogout() {
    // Clear user profile data from storage
    safeStorage.removeItem('aether-user-name');
    safeStorage.removeItem('aether-user-avatar');
    // Reset in-memory task state
    tasksState = [];
    // Reset UI elements
    const elLoginOverlay = document.getElementById('login-screen-root');
    if (elLoginOverlay) {
        elLoginOverlay.classList.add('active');
        elLoginOverlay.style.display = 'block';
        elLoginOverlay.style.opacity = '1';
        elLoginOverlay.style.pointerEvents = 'auto';
    }
    // Hide all main panels
    elPanelDashboard.classList.remove('active');
    elPanelPlanner.classList.remove('active');
    elPanelTemplates.classList.remove('active');
    elPanelReminders.classList.remove('active');
    currentPanel = null;
    // Reset sidebar user display
    const sideName = document.querySelector('.sidebar .user-name');
    if (sideName) sideName.textContent = 'Achiever';
    const sideAvatar = document.querySelector('.sidebar .avatar');
    if (sideAvatar) {
        sideAvatar.textContent = '🚀';
        sideAvatar.style.background = "linear-gradient(135deg, var(--accent-purple), var(--accent-teal))";
    }
    // Reset login form fields to defaults
    const loginInput = document.getElementById('login-username');
    if (loginInput) loginInput.value = '';
    const avatarOptions = document.querySelectorAll('.avatar-emoji-option');
    avatarOptions.forEach(opt => opt.classList.toggle('active', opt.getAttribute('data-emoji') === '🚀'));
    // Provide user feedback
    playSuccessSynth();
    // Optionally trigger confetti for logout
    const sidebar = document.querySelector('.sidebar');
    if (sidebar) triggerTaskConfetti(sidebar);
}
// Duplicate logout code removed

