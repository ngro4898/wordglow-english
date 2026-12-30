/* 词光英语 · 主逻辑（完全离线，支持 Android TTS 桥接） */
var STORE_KEY = "wg_v1_english_state";
var THEME = {
  1: { dark: "#F26A3D", soft: "#FFF0E8", glow: "rgba(255,138,91,.30)" },
  2: { dark: "#2A9D95", soft: "#E7F8F6", glow: "rgba(63,184,175,.30)" },
  3: { dark: "#3574D4", soft: "#EAF3FF", glow: "rgba(74,144,226,.30)" },
  4: { dark: "#6352D8", soft: "#F0EDFF", glow: "rgba(124,107,232,.30)" },
  5: { dark: "#D94F85", soft: "#FFF0F6", glow: "rgba(232,106,156,.30)" },
  6: { dark: "#E08A1E", soft: "#FFF5E6", glow: "rgba(242,169,59,.30)" }
};

var S = null;
var session = null;
var quiz = null;
var activeTopic = "全部";
var expandedWord = null;
var currentTab = "home";

/* ---------- 数据与存储 ---------- */
function todayStr() {
  var d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function freshGrade() {
  return { words: {}, learnedToday: { date: "", count: 0 }, quizHistory: [], wrongWords: [] };
}
function defaultState() {
  return { grade: 0, chosen: false, dailyGoal: 0, rate: 0, autoSpeak: true, stars: 0, checkins: [], badges: [], grades: {} };
}
function safeParse(str) {
  try { return JSON.parse(str || "null"); } catch (e) { return null; }
}
function loadState() {
  var raw = localStorage.getItem(STORE_KEY);
  if (!raw && window.__WG_SAVED_STATE__) raw = window.__WG_SAVED_STATE__;
  var st = safeParse(raw);
  if (!st && window.AndroidBridge && AndroidBridge.loadData) {
    st = safeParse(AndroidBridge.loadData(STORE_KEY));
  }
  S = Object.assign(defaultState(), st || {});
  if (!S.grades || typeof S.grades !== "object") S.grades = {};
  if (!Array.isArray(S.checkins)) S.checkins = [];
  if (!Array.isArray(S.badges)) S.badges = [];
}
function saveState() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) {}
  if (window.AndroidBridge && AndroidBridge.saveData) {
    try { AndroidBridge.saveData(STORE_KEY, JSON.stringify(S)); } catch (e) {}
  }
}
function gState(g) {
  g = g || S.grade;
  if (!S.grades[g]) S.grades[g] = freshGrade();
  return S.grades[g];
}
function wordsOf(g) { return GRADE_DATA[g || S.grade].words; }
function rec(word, g) {
  return gState(g).words[word] || { level: 0, due: 0, seen: 0, wrong: 0, fav: false };
}
function masteredCount(g) {
  var gs = gState(g), n = 0;
  for (var k in gs.words) if (gs.words[k].level >= 3) n++;
  return n;
}
function streakDays() {
  var set = {};
  S.checkins.forEach(function (d) { set[d] = true; });
  var d = new Date();
  if (!set[todayStr()]) d.setDate(d.getDate() - 1);
  var count = 0;
  while (true) {
    var key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    if (!set[key]) break;
    count++;
    d.setDate(d.getDate() - 1);
  }
  return count;
}
function checkin() {
  var t = todayStr();
  if (S.checkins.indexOf(t) < 0) { S.checkins.push(t); if (S.checkins.length > 400) S.checkins = S.checkins.slice(-400); }
}
function todayLearned() {
  var gs = gState();
  return gs.learnedToday.date === todayStr() ? gs.learnedToday.count : 0;
}
function addStars(n) { S.stars += n; }

/* ---------- 主题与通用 UI ---------- */
function applyTheme() {
  var g = S.grade || 3, t = THEME[g], cfg = GRADE_DATA[g];
  var r = document.documentElement.style;
  r.setProperty("--grade", cfg.color);
  r.setProperty("--grade-dark", t.dark);
  r.setProperty("--grade-soft", t.soft);
  r.setProperty("--grade-glow", t.glow);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", cfg.color);
  document.getElementById("topGradeBtn").textContent = cfg.emoji + " " + cfg.name + " ▾";
  document.getElementById("homeGradeTag").textContent = cfg.tag;
}
function toast(msg) {
  var el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(function () { el.classList.remove("show"); }, 2100);
}
function showModal(title, msg, onConfirm) {
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalMsg").textContent = msg;
  document.getElementById("modalConfirm").onclick = function () { closeModal(); onConfirm(); };
  document.getElementById("modal").classList.add("show");
}
function closeModal() { document.getElementById("modal").classList.remove("show"); }
function go(tab) {
  currentTab = tab;
  var pages = document.querySelectorAll(".tab-page");
  for (var i = 0; i < pages.length; i++) pages[i].classList.remove("active");
  document.getElementById("page-" + tab).classList.add("active");
  var navs = document.querySelectorAll(".nav-item");
  for (var j = 0; j < navs.length; j++) navs[j].classList.toggle("active", navs[j].getAttribute("data-tab") === tab);
  document.getElementById("main").scrollTop = 0;
  if (tab === "home") renderHome();
  if (tab === "learn") renderLearn();
  if (tab === "quiz" && !quiz) renderQuizMenu();
  if (tab === "words") { renderTopics(); renderWordList(); }
  if (tab === "me") renderMe();
}

/* ---------- 发音 ---------- */
function __wgSpeakLocal(text, rate) {
  try {
    if (!window.speechSynthesis) return false;
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = Math.max(0.4, Math.min(1.3, rate || 0.85));
    window.speechSynthesis.speak(u);
    return true;
  } catch (e) { return false; }
}
window.__wgFallbackSpeak = __wgSpeakLocal;

function speakText(text, slow) {
  if (!text) return;
  var base = S.rate || GRADE_DATA[S.grade || 3].rate || 0.85;
  var rate = base * (slow ? 0.62 : 1);
  if (!isFinite(rate) || rate <= 0) rate = 0.85;
  rate = Math.max(0.4, Math.min(1.3, rate));
  var ev = window.event;
  var btn = ev && (ev.currentTarget || (ev.target && ev.target.closest && ev.target.closest("button")));
  if (btn && btn.classList) {
    btn.classList.add("speaking");
    setTimeout(function () { btn.classList.remove("speaking"); }, 450);
  }
  if (window.AndroidBridge && AndroidBridge.speak) {
    AndroidBridge.speak(text, rate);
    return;
  }
  if (!__wgSpeakLocal(text, rate)) toast("当前设备暂不支持语音朗读，请检查系统文字转语音设置");
}
function buzz(ms) {
  if (window.AndroidBridge && AndroidBridge.vibrate) AndroidBridge.vibrate(ms || 30);
}
function openTtsSettings() {
  if (window.AndroidBridge && AndroidBridge.openTtsSettings) {
    AndroidBridge.openTtsSettings();
  } else {
    toast("请在手机「设置 - 文字转语音」中下载英语语音包");
  }
}

/* ---------- 徽章 ---------- */
function checkBadges() {
  var got = S.badges;
  function add(id) {
    if (got.indexOf(id) < 0) {
      got.push(id);
      var b = BADGES.filter(function (x) { return x.id === id; })[0];
      if (b) toast("🎉 解锁徽章：" + b.icon + " " + b.name);
    }
  }
  var totalMastered = 0;
  for (var g = 1; g <= 6; g++) totalMastered += masteredCount(g);
  if (S.checkins.length > 0) add("first");
  if (totalMastered >= 10) add("ten");
  if (totalMastered >= 30) add("thirty");
  if (streakDays() >= 3) add("streak3");
  if (streakDays() >= 7) add("streak7");
  gState().quizHistory.forEach(function (h) {
    if (h.score >= 90) add("quiz90");
    if (h.score === 100) add("all100");
  });
}
function badgeHtml(compact) {
  return BADGES.map(function (b) {
    var has = S.badges.indexOf(b.id) >= 0;
    return '<div class="badge-chip ' + (has ? "got" : "") + '" title="' + b.desc + '"><span class="bi">' + b.icon + '</span><span>' + b.name + '</span></div>';
  }).join("");
}

/* ---------- 首页 ---------- */
function renderHome() {
  var cfg = GRADE_DATA[S.grade];
  var gs = gState();
  var mastered = masteredCount(S.grade), total = wordsOf(S.grade).length;
  var learned = todayLearned(), goal = S.dailyGoal || cfg.goal;
  var due = dueWords().length;
  document.getElementById("statMastered").textContent = mastered + "/" + total;
  document.getElementById("statStreak").textContent = streakDays();
  document.getElementById("statTotal").textContent = S.stars;
  document.getElementById("topStars").textContent = S.stars;
  document.getElementById("heroHi").textContent = cfg.emoji + " " + cfg.name + " · " + cfg.tag;
  document.getElementById("heroTitle").textContent = learned >= goal ? "太棒了！今日目标已完成 🎉" : "今天也一起学英语吧";
  document.getElementById("homeProgress").style.width = Math.min(100, learned / goal * 100) + "%";
  document.getElementById("homeProgressText").textContent = "今日已学 " + learned + " / " + goal + " 词";
  document.getElementById("reviewCount").textContent = due + " 个待复习";
  document.getElementById("wordCount").textContent = total + " 个词";
  var q = DAILY_QUOTES[S.grade][(new Date().getDate()) % DAILY_QUOTES[S.grade].length];
  document.getElementById("quoteEn").textContent = q[0];
  document.getElementById("quoteCn").textContent = q[1];
  document.getElementById("badgeRow").innerHTML = badgeHtml();
  document.getElementById("badgeCount").textContent = S.badges.length + " / " + BADGES.length;
}

/* ---------- 学习 ---------- */
function dueWords() {
  var now = Date.now(), list = wordsOf(S.grade);
  return list.filter(function (w) { var r = rec(w[0]); return r.level > 0 && r.due <= now; });
}
function buildQueue(mode) {
  var list = wordsOf(S.grade), now = Date.now();
  var due = [], fresh = [], other = [];
  list.forEach(function (w) {
    var r = rec(w[0]);
    if (r.level > 0 && r.due <= now) due.push(w[0]);
    else if (r.level === 0 && r.seen === 0) fresh.push(w[0]);
    else if (r.level < 3) other.push(w[0]);
  });
  shuffle(due); shuffle(fresh); shuffle(other);
  var q;
  if (mode === "review") {
    q = due.slice();
    if (!q.length) q = list.filter(function (w) { return rec(w[0]).level > 0; }).map(function (w) { return w[0]; });
    return q.slice(0, 20);
  }
  var goal = S.dailyGoal || GRADE_DATA[S.grade].goal;
  var need = Math.max(0, goal - todayLearned());
  q = due.concat(fresh, other).slice(0, Math.max(need, 5));
  return q;
}
function shuffle(a) {
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function startLearn(mode) {
  mode = mode || "daily";
  var q = buildQueue(mode);
  if (!q.length) {
    if (mode === "review") { toast("还没有需要复习的单词，先去学习新词吧 😊"); go("learn"); session = null; renderLearn(); return; }
    toast("本年级单词都学完啦，去测验巩固一下吧！");
    go("quiz");
    return;
  }
  session = { mode: mode, queue: q, idx: 0, right: 0, total: q.length, stars: 0 };
  go("learn");
}
function startReview() { startLearn("review"); }
function findWordObj(name) {
  var list = wordsOf(S.grade);
  for (var i = 0; i < list.length; i++) if (list[i][0] === name) return list[i];
  return null;
}
function renderLearn() {
  var box = document.getElementById("learnContainer");
  if (!session || session.idx >= session.queue.length) {
    if (session && session.idx >= session.queue.length) {
      box.innerHTML = '<div class="card learn-empty"><span class="big">🎉</span>' +
        '<h2 style="margin:0 0 8px">本轮学习完成！</h2>' +
        '<p style="color:var(--muted);font-size:14px;line-height:1.7">共学习 ' + session.total + ' 个单词<br>获得 ⭐ ' + session.stars + ' 颗星星</p>' +
        '<div style="display:flex;gap:10px;margin-top:16px"><button class="btn-primary" style="flex:1" onclick="startLearn(\'daily\')">继续学习</button>' +
        '<button class="btn-ghost" style="flex:1" onclick="go(\'quiz\')">去测验</button></div></div>';
      document.getElementById("learnTitle").textContent = "学习完成";
      document.getElementById("learnProgress").textContent = session.total + " / " + session.total;
      document.getElementById("learnBar").style.width = "100%";
      return;
    }
    box.innerHTML = '<div class="card learn-empty"><span class="big">📚</span>' +
      '<h2 style="margin:0 0 8px">准备好学英语了吗？</h2>' +
      '<p style="color:var(--muted);font-size:14px;line-height:1.7">当前年级：' + GRADE_DATA[S.grade].name + '<br>' + GRADE_DATA[S.grade].desc + '</p>' +
      '<button class="btn-primary" style="width:100%;margin-top:14px" onclick="startLearn(\'daily\')">▶ 开始今日学习</button>' +
      '<button class="btn-ghost" style="width:100%;margin-top:10px" onclick="startReview()">🔁 只复习到期单词</button></div>';
    document.getElementById("learnTitle").textContent = "今日学习";
    document.getElementById("learnProgress").textContent = todayLearned() + " / " + (S.dailyGoal || GRADE_DATA[S.grade].goal);
    document.getElementById("learnBar").style.width = Math.min(100, todayLearned() / (S.dailyGoal || GRADE_DATA[S.grade].goal) * 100) + "%";
    return;
  }
  var name = session.queue[session.idx];
  var w = findWordObj(name);
  if (!w) { session.idx++; renderLearn(); return; }
  var r = rec(name);
  document.getElementById("learnTitle").textContent = session.mode === "review" ? "🔁 复习时间" : "📖 今日新词";
  document.getElementById("learnProgress").textContent = (session.idx + 1) + " / " + session.total;
  document.getElementById("learnBar").style.width = (session.idx / session.total * 100) + "%";
  box.innerHTML =
    '<div class="word-card flip" id="wordCard">' +
      '<span class="word-tag">' + w[7] + (r.level >= 3 ? " · 已掌握" : "") + '</span>' +
      '<button class="fav-btn" onclick="toggleFav(\'' + esc(name) + '\')">' + (r.fav ? "❤️" : "🤍") + '</button>' +
      '<div class="word-emoji">' + w[4] + '</div>' +
      '<div class="word-text">' + esc(w[0]) + '</div>' +
      '<div class="word-phonetic">' + esc(w[1]) + '</div>' +
      '<div class="word-play-row">' +
        '<button class="icon-speak" onclick="speakText(\'' + esc(w[0]) + '\')">🔊 听发音</button>' +
        '<button class="icon-speak slow" onclick="speakText(\'' + esc(w[0]) + '\',true)">🐢 慢速跟读</button>' +
      '</div>' +
      '<div class="word-pos">' + esc(w[2]) + '</div>' +
      '<div class="word-cn">' + esc(w[3]) + '</div>' +
      '<div class="word-example">' +
        '<button class="ex-play" onclick="speakText(\'' + esc(w[5]) + '\')">🔊</button>' +
        '<div class="ex-en">' + esc(w[5]) + '</div>' +
        '<div class="ex-cn">' + esc(w[6]) + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="learn-actions">' +
      '<button class="act-btn act-bad" onclick="answerWord(\'bad\')">😅 不认识</button>' +
      '<button class="act-btn act-mid" onclick="answerWord(\'mid\')">🤔 有点模糊</button>' +
      '<button class="act-btn act-good" onclick="answerWord(\'good\')">😄 认识</button>' +
    '</div>';
  if (S.autoSpeak) setTimeout(function () { if (session && session.queue[session.idx] === name) speakText(name); }, 250);
}
function answerWord(result) {
  if (!session) return;
  var name = session.queue[session.idx];
  var gs = gState(), r = rec(name), now = Date.now();
  r.seen = (r.seen || 0) + 1;
  if (result === "bad") {
    r.level = 0; r.due = now + 10 * 60 * 1000; r.wrong = (r.wrong || 0) + 1;
    if (gs.wrongWords.indexOf(name) < 0) gs.wrongWords.push(name);
  } else if (result === "mid") {
    r.level = Math.max(1, r.level + 1);
    r.due = now + 864e5 * (r.level <= 1 ? 1 : 2);
  } else {
    r.level = Math.min(5, Math.max(2, r.level + 2));
    r.due = now + 864e5 * [1, 2, 4, 7, 15][Math.min(4, r.level - 1)];
    session.right++;
    var wi = gs.wrongWords.indexOf(name);
    if (wi >= 0 && r.level >= 3) gs.wrongWords.splice(wi, 1);
  }
  gs.words[name] = r;
  if (gs.learnedToday.date !== todayStr()) gs.learnedToday = { date: todayStr(), count: 0 };
  gs.learnedToday.count++;
  checkin();
  var gain = 1;
  if (result === "good" && r.level >= 3 && r.seen === 3) gain = 2;
  addStars(gain);
  session.stars += gain;
  session.idx++;
  if (result === "good") buzz(25); else buzz(15);
  checkBadges();
  saveState();
  if (todayLearned() === (S.dailyGoal || GRADE_DATA[S.grade].goal)) { addStars(5); toast("🎊 今日目标达成！额外奖励 5 颗星"); saveState(); }
  renderLearn();
}
function toggleFav(name) {
  var gs = gState(), r = rec(name);
  r.fav = !r.fav;
  gs.words[name] = r;
  saveState();
  toast(r.fav ? "❤️ 已加入收藏" : "已取消收藏");
  if (session) renderLearn(); else renderWordList();
}

/* ---------- 测验 ---------- */
function renderQuizMenu() {
  var gs = gState();
  var high = gs.quizHistory.length ? Math.max.apply(null, gs.quizHistory.map(function (h) { return h.score; })) : 0;
  var canSpell = S.grade >= 4;
  document.getElementById("quizContainer").innerHTML =
    '<div class="card" style="background:linear-gradient(135deg,var(--grade),var(--grade-dark));color:#fff">' +
      '<div style="font-size:13px;opacity:.9">' + GRADE_DATA[S.grade].emoji + ' ' + GRADE_DATA[S.grade].name + '专项测验</div>' +
      '<div style="font-size:22px;font-weight:900;margin:6px 0">闯关答对赢星星 ⭐</div>' +
      '<div style="font-size:12px;opacity:.88">最高分：' + high + ' 分 · 每次 10 题 · 答错自动收入错题本</div>' +
    '</div>' +
    '<div class="section-title">选择测验模式</div>' +
    '<div class="quiz-modes">' +
      '<button class="mode-item" onclick="startQuiz(\'meaning\')"><span class="mi">🔤</span><div><b>看单词选中文</b><small>巩固词义记忆，适合所有年级</small></div></button>' +
      '<button class="mode-item" onclick="startQuiz(\'listen\')"><span class="mi">🎧</span><div><b>听发音选单词</b><small>锻炼听力，跟读更标准</small></div></button>' +
      '<button class="mode-item ' + (canSpell ? '' : 'locked') + '" onclick="' + (canSpell ? 'startQuiz(\'spell\')' : 'toast(\'拼写闯关四至六年级开放，加油升级吧！\')') + '"><span class="mi">✍️</span><div><b>看中文拼单词</b><small>' + (canSpell ? '挑战拼写，小升初必备' : '四至六年级解锁') + '</small></div></button>' +
    '</div>' +
    (gs.wrongWords.length ? '<div class="card" style="margin-top:14px"><div style="display:flex;justify-content:space-between;align-items:center"><b>📌 错题本（' + gs.wrongWords.length + ' 词）</b><button class="btn-ghost" onclick="startQuiz(\'wrong\')">专练错题</button></div><p style="font-size:12px;color:var(--muted);margin:8px 0 0">' + gs.wrongWords.slice(0, 8).map(function (w) { return esc(w); }).join(" · ") + '</p></div>' : '');
}
function startQuiz(mode) {
  var list = wordsOf(S.grade);
  var picked = [];
  if (mode === "wrong") {
    picked = gState().wrongWords.filter(function (w) { return !!findWordObj(w); });
    if (!picked.length) { toast("错题本是空的，真棒！"); return; }
    mode = "meaning";
  }
  var pool = shuffle(list.slice());
  for (var i = 0; i < pool.length && picked.length < 10; i++) {
    if (picked.indexOf(pool[i][0]) < 0) picked.push(pool[i][0]);
  }
  var qs = picked.map(function (name) {
    var w = findWordObj(name);
    var distract = shuffle(list.filter(function (x) { return x[0] !== name; })).slice(0, 3);
    var options, answer;
    if (mode === "meaning") {
      options = shuffle([w[3]].concat(distract.map(function (x) { return x[3]; })));
      answer = w[3];
    } else if (mode === "listen") {
      options = shuffle([w[0]].concat(distract.map(function (x) { return x[0]; })));
      answer = w[0];
    } else {
      options = []; answer = w[0];
    }
    return { word: w, mode: mode, options: options, answer: answer };
  });
  quiz = { mode: mode, qs: qs, idx: 0, score: 0, right: 0, wrong: [], stars: 0, answered: false };
  renderQuestion();
}
function renderQuestion() {
  if (quiz.idx >= quiz.qs.length) { renderQuizResult(); return; }
  var q = quiz.qs[quiz.idx], w = q.word;
  var head = '<div class="quiz-q-num"><span>第 ' + (quiz.idx + 1) + ' / ' + quiz.qs.length + ' 题</span><span>✅ 答对 ' + quiz.right + '</span></div>' +
    '<div class="progress-track" style="background:#E5ECF5;margin-bottom:14px"><div class="progress-fill" style="background:var(--grade);width:' + (quiz.idx / quiz.qs.length * 100) + '%"></div></div>';
  var body = "";
  if (q.mode === "meaning") {
    body = '<div class="quiz-prompt"><div style="font-size:46px">' + w[4] + '</div><div class="quiz-word">' + esc(w[0]) + '</div><div class="quiz-hint">' + esc(w[1]) + ' <button onclick="speakText(\'' + esc(w[0]) + '\')" style="color:var(--grade);font-weight:800">🔊</button></div></div>' +
      '<div class="options">' + q.options.map(function (o, i) {
        return '<button class="opt" onclick="pickOption(' + i + ')"><span class="opt-key">' + "ABCD"[i] + '</span>' + esc(o) + '</button>';
      }).join("") + '</div>';
  } else if (q.mode === "listen") {
    body = '<div class="quiz-prompt"><div style="font-size:56px">🎧</div><div class="quiz-hint" style="margin:10px 0">点喇叭听单词，选出正确的英文</div>' +
      '<button class="icon-speak" style="margin:6px auto 0" onclick="speakText(\'' + esc(w[0]) + '\')">🔊 再听一遍</button>' +
      '<button class="icon-speak slow" style="margin:8px auto 0" onclick="speakText(\'' + esc(w[0]) + '\',true)">🐢 慢速</button></div>' +
      '<div class="options">' + q.options.map(function (o, i) {
        return '<button class="opt" onclick="pickOption(' + i + ')"><span class="opt-key">' + "ABCD"[i] + '</span>' + esc(o) + '</button>';
      }).join("") + '</div>';
  } else {
    var hint = w[0][0] + " " + "_".repeat(Math.max(1, w[0].length - 1)) + "  (" + w[0].length + " 个字母)";
    body = '<div class="quiz-prompt"><div style="font-size:46px">' + w[4] + '</div><div class="quiz-word" style="font-size:25px">' + esc(w[3]) + '</div>' +
      '<div class="quiz-hint">' + esc(w[1]) + ' · 提示：' + hint + '</div>' +
      '<button class="icon-speak" style="margin:12px auto 0" onclick="speakText(\'' + esc(w[0]) + '\')">🔊 听发音</button></div>' +
      '<input class="spell-input" id="spellInput" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入英文单词" onkeydown="if(event.key===\'Enter\')submitSpell()">' +
      '<button class="btn-primary" style="width:100%;margin-top:12px" onclick="submitSpell()">提交答案</button>';
  }
  body += '<div class="feedback" id="quizFeedback"></div>' +
    '<button class="btn-ghost" id="quizNextBtn" style="display:none;width:100%;margin-top:12px" onclick="nextQuestion()">下一题 →</button>';
  document.getElementById("quizContainer").innerHTML = head + body;
  if (q.mode === "listen") setTimeout(function () { speakText(w[0]); }, 250);
  if (q.mode === "spell") setTimeout(function () { try { document.getElementById("spellInput").focus(); } catch (e) {} }, 150);
}
function showFeedback(ok, text) {
  var fb = document.getElementById("quizFeedback");
  fb.className = "feedback show " + (ok ? "ok" : "no");
  fb.textContent = text;
  document.getElementById("quizNextBtn").style.display = "block";
  buzz(ok ? 30 : 60);
}
function pickOption(i) {
  if (quiz.answered) return;
  quiz.answered = true;
  var q = quiz.qs[quiz.idx], val = q.options[i], ok = val === q.answer;
  var btns = document.querySelectorAll(".opt");
  for (var k = 0; k < btns.length; k++) {
    btns[k].classList.add("disabled");
    if (q.options[k] === q.answer) btns[k].classList.add("right");
  }
  if (!ok) btns[i].classList.add("wrong");
  finishAnswer(ok, q.word);
}
function submitSpell() {
  if (quiz.answered) return;
  var inp = document.getElementById("spellInput");
  var val = (inp.value || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!val) { toast("先输入单词再提交哦"); return; }
  quiz.answered = true;
  inp.disabled = true;
  var q = quiz.qs[quiz.idx];
  var ok = val === q.answer.toLowerCase();
  finishAnswer(ok, q.word);
}
function finishAnswer(ok, w) {
  var q = quiz.qs[quiz.idx];
  if (ok) { quiz.right++; quiz.score += Math.round(100 / quiz.qs.length); quiz.stars += 2; addStars(2); }
  else {
    var gs = gState();
    if (gs.wrongWords.indexOf(w[0]) < 0) gs.wrongWords.push(w[0]);
    if (quiz.wrong.indexOf(w[0]) < 0) quiz.wrong.push(w[0]);
    var r = rec(w[0]); r.wrong = (r.wrong || 0) + 1; r.level = 0; r.due = Date.now() + 10 * 60 * 1000;
    gs.words[w[0]] = r;
  }
  checkBadges(); saveState();
  showFeedback(ok, (ok ? "✅ 答对啦！+2 ⭐  " : "❌ 正确答案是：" + q.answer + "  ") + w[3] + " · " + w[5]);
}
function nextQuestion() {
  quiz.idx++; quiz.answered = false;
  renderQuestion();
}
function renderQuizResult() {
  var score = quiz.score;
  var emoji = score >= 90 ? "🏆" : score >= 60 ? "🎉" : "💪";
  var comment = score >= 90 ? "太厉害了，几乎全对！" : score >= 60 ? "很不错，继续加油！" : "多练几次就会越来越棒！";
  var gs = gState();
  gs.quizHistory.push({ score: score, date: todayStr(), mode: quiz.mode });
  if (gs.quizHistory.length > 50) gs.quizHistory = gs.quizHistory.slice(-50);
  checkBadges(); saveState();
  var wrongHtml = quiz.wrong.length ? '<div class="card" style="text-align:left"><b>📌 本轮错题</b><div style="margin-top:10px">' + quiz.wrong.map(function (w) {
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px solid var(--line);font-size:14px"><span><b>' + esc(w[0]) + '</b> ' + esc(w[1]) + ' · ' + esc(w[3]) + '</span><button onclick="speakText(\'' + esc(w[0]) + '\')">🔊</button></div>';
  }).join("") + '</div></div>' : "";
  document.getElementById("quizContainer").innerHTML =
    '<div class="card score-card"><div class="score-emoji">' + emoji + '</div>' +
      '<div class="score-num">' + score + ' 分</div>' +
      '<div class="score-detail">答对 ' + quiz.right + ' / ' + quiz.qs.length + ' 题 · 获得 ⭐ ' + quiz.stars + ' 颗<br>' + comment + '</div>' +
      '<div style="display:flex;gap:10px"><button class="btn-primary" style="flex:1" onclick="startQuiz(\'' + quiz.mode + '\')">再来一轮</button>' +
      '<button class="btn-ghost" style="flex:1" onclick="quiz=null;renderQuizMenu()">返回</button></div>' +
    '</div>' + wrongHtml;
}
/* ---------- 词库 ---------- */
function renderTopics() {
  var tags = ["全部"];
  wordsOf().forEach(function (w) { if (tags.indexOf(w[7]) < 0) tags.push(w[7]); });
  if (tags.indexOf(activeTopic) < 0) activeTopic = "全部";
  document.getElementById("topicChips").innerHTML = tags.map(function (t) {
    return '<button class="chip ' + (t === activeTopic ? "active" : "") + '" onclick="activeTopic=\'' + esc(t) + '\';renderTopics();renderWordList()">' + esc(t) + '</button>';
  }).join("");
}
function renderWordList() {
  var kw = (document.getElementById("searchInput").value || "").trim().toLowerCase();
  var list = wordsOf().filter(function (w) {
    if (activeTopic !== "全部" && w[7] !== activeTopic) return false;
    if (kw && w[0].toLowerCase().indexOf(kw) < 0 && w[3].indexOf(kw) < 0) return false;
    return true;
  });
  document.getElementById("wordResultCount").textContent = "共 " + list.length + " 个单词 · " + GRADE_DATA[S.grade].name;
  var html = list.map(function (w) {
    var r = rec(w[0]);
    var status = r.level >= 3 ? "mastered" : r.seen ? "learning" : "";
    var detail = expandedWord === w[0] ?
      '<div style="background:#F7FAFE;border-radius:13px;padding:10px 12px;margin-top:9px;font-size:13px;line-height:1.6">' +
        '<div style="font-weight:700">' + esc(w[5]) + ' <button onclick="speakText(\'' + esc(w[5]) + '\')">🔊</button></div>' +
        '<div style="color:var(--muted);margin-top:3px">' + esc(w[6]) + '</div>' +
        '<div style="color:var(--muted);margin-top:5px;font-size:11px">学习状态：' + (r.level >= 3 ? "✅ 已掌握" : r.seen ? "🔄 学习中" : "🆕 未学习") + (r.fav ? " · ❤️ 已收藏" : "") + '</div>' +
      '</div>' : "";
    return '<div class="wlist-item" onclick="expandedWord=expandedWord===\'' + esc(w[0]) + '\'?null:\'' + esc(w[0]) + '\';renderWordList()">' +
      '<div class="wlist-emoji">' + w[4] + '</div>' +
      '<div class="wlist-main"><div class="wlist-word">' + esc(w[0]) + '<span class="wlist-ph">' + esc(w[1]) + '</span></div>' +
      '<div class="wlist-cn">' + esc(w[2]) + ' ' + esc(w[3]) + ' · ' + esc(w[7]) + '</div>' + detail + '</div>' +
      '<div class="wlist-actions"><span class="status-dot ' + status + '"></span>' +
      '<button class="mini-btn" onclick="event.stopPropagation();speakText(\'' + esc(w[0]) + '\')">🔊</button>' +
      '<button class="mini-btn ' + (r.fav ? "faved" : "") + '" onclick="event.stopPropagation();toggleFav(\'' + esc(w[0]) + '\')">' + (r.fav ? "❤️" : "🤍") + '</button>' +
      '</div></div>';
  }).join("");
  document.getElementById("wordList").innerHTML = html || '<div class="card" style="text-align:center;color:var(--muted)">没有找到匹配的单词</div>';
}

/* ---------- 我的 ---------- */
function renderMe() {
  var cfg = GRADE_DATA[S.grade];
  document.getElementById("gradeGrid").innerHTML = [1, 2, 3, 4, 5, 6].map(function (g) {
    var c = GRADE_DATA[g], m = masteredCount(g), t = c.words.length;
    return '<button class="grade-option ' + (g === S.grade ? "active" : "") + '" onclick="pickGrade(' + g + ')">' +
      '<div class="go-top"><span class="go-name">' + c.name + '</span><span class="go-emoji">' + c.emoji + '</span></div>' +
      '<div class="go-tag">' + c.tag + '</div>' +
      '<div class="go-prog">已掌握 ' + m + ' / ' + t + '</div></button>';
  }).join("");
  var hist = gState().quizHistory;
  var avg = hist.length ? Math.round(hist.reduce(function (a, b) { return a + b.score; }, 0) / hist.length) : "--";
  document.getElementById("meMastered").textContent = masteredCount(S.grade);
  document.getElementById("meQuizAvg").textContent = avg;
  document.getElementById("meStars").textContent = S.stars;
  document.getElementById("goalValue").textContent = S.dailyGoal || cfg.goal;
  document.getElementById("autoSpeakSwitch").classList.toggle("on", !!S.autoSpeak);
  var curRate = S.rate || cfg.rate;
  var rateBtns = document.querySelectorAll("#rateSeg button");
  for (var i = 0; i < rateBtns.length; i++) rateBtns[i].classList.toggle("active", Math.abs(parseFloat(rateBtns[i].getAttribute("data-rate")) - curRate) < 0.06);
  document.getElementById("badgeWall").innerHTML = badgeHtml();
  var days = [], now = new Date();
  for (var k = 6; k >= 0; k--) {
    var d = new Date(now); d.setDate(now.getDate() - k);
    var key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    days.push('<div class="day-cell ' + (k === 0 ? "today" : "") + '"><b>' + "日一二三四五六"[d.getDay()] + '</b><span>' + (S.checkins.indexOf(key) >= 0 ? "✅" : "·") + '</span></div>');
  }
  document.getElementById("dailyWeek").innerHTML = days.join("");
}
function pickGrade(g) {
  if (g === S.grade) return;
  S.grade = g;
  S.dailyGoal = GRADE_DATA[g].goal;
  S.rate = GRADE_DATA[g].rate;
  session = null; quiz = null; expandedWord = null; activeTopic = "全部";
  applyTheme(); saveState(); renderHome(); renderMe();
  toast("已切换到 " + GRADE_DATA[g].name + "，" + GRADE_DATA[g].desc);
}
function changeGoal(delta) {
  var goal = (S.dailyGoal || GRADE_DATA[S.grade].goal) + delta;
  goal = Math.max(4, Math.min(40, goal));
  S.dailyGoal = goal;
  saveState(); renderMe(); renderHome();
}
function setRate(r) {
  S.rate = r; saveState(); renderMe();
  toast("发音语速已调整：" + (r < 0.8 ? "慢速" : r < 0.95 ? "标准" : "稍快"));
  speakText("Hello, let us learn English");
}
function toggleAutoSpeak() {
  S.autoSpeak = !S.autoSpeak;
  saveState(); renderMe();
}
function confirmReset() {
  showModal("重置学习进度", "确定要清空「" + GRADE_DATA[S.grade].name + "」的单词掌握记录、测验成绩和错题本吗？其他年级不受影响。", function () {
    S.grades[S.grade] = freshGrade();
    session = null; quiz = null;
    saveState(); renderMe(); renderHome();
    toast("已重置 " + GRADE_DATA[S.grade].name + " 的进度");
  });
}

/* ---------- 工具与启动 ---------- */
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "\\'");
}
function onBackPressed() {
  if (document.getElementById("modal").classList.contains("show")) { closeModal(); return; }
  if (document.getElementById("welcome").classList.contains("show")) return;
  if (currentTab !== "home") { go("home"); return; }
  if (window.AndroidBridge && AndroidBridge.exitApp) AndroidBridge.exitApp();
}
function initWelcome() {
  document.getElementById("welcomeGrid").innerHTML = [1, 2, 3, 4, 5, 6].map(function (g) {
    var c = GRADE_DATA[g];
    return '<button class="welcome-card" onclick="chooseGrade(' + g + ')">' +
      '<div class="wc-top"><span class="wc-name">' + c.name + '</span><span class="wc-emoji">' + c.emoji + '</span></div>' +
      '<div class="wc-tag" style="color:' + c.color + '">' + c.tag + '</div>' +
      '<div class="wc-desc">' + c.desc + '</div></button>';
  }).join("");
  document.getElementById("welcome").classList.add("show");
}
function chooseGrade(g) {
  S.chosen = true; S.grade = g; S.dailyGoal = GRADE_DATA[g].goal; S.rate = GRADE_DATA[g].rate;
  document.getElementById("welcome").classList.remove("show");
  applyTheme(); saveState(); renderHome();
  toast("欢迎来到 " + GRADE_DATA[g].name + "，开始学习吧！");
}
function boot() {
  loadState();
  if (!S.chosen || !GRADE_DATA[S.grade]) { S.grade = 3; applyTheme(); initWelcome(); }
  else { applyTheme(); renderHome(); }
  var w = document.getElementById("welcome");
  if (w) w.addEventListener("backbutton", function (e) { e.preventDefault(); });
}
boot();
