const STORAGE_KEY = "muc-stories-v1";
const SEEDED_KEY = "muc-seeded-v1";
const SHARED_API =
  location.protocol === "file:" ? "http://127.0.0.1:8765/api/stories" : "/api/stories";

const HSK_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const TOPIC_SUGGESTIONS = [
  "日常生活",
  "旅行",
  "美食",
  "工作",
  "校园",
  "家庭",
  "爱情",
  "历史",
  "科幻",
  "动物",
];

let pendingImage = null;
let confirmDelete = false;
let activeRoute = "";
let libraryHash = "#/";
let showPinyin = localStorage.getItem("muc-pinyin") !== "0";
let storyCache = [];
let usingSharedFile = false;

function cover(svg) {
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}

function samples() {
  return [
    {
      id: "sample-morning",
      title: "早上的豆浆",
      image: cover(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
        <rect width="800" height="800" fill="#f3e2c8"/>
        <ellipse cx="400" cy="470" rx="210" ry="78" fill="#e7c9a4"/>
        <path d="M230 430c20 150 320 150 340 0" fill="#f7f1e4" stroke="#8c4a32" stroke-width="14"/>
        <path d="M250 430h300" fill="none" stroke="#c47a52" stroke-width="10"/>
        <path d="M330 250c20 40-20 50 0 90M400 220c24 48-24 58 0 108M470 250c18 40-18 50 0 90" fill="none" stroke="#b43324" stroke-width="8" stroke-linecap="round"/>
      </svg>`),
      minutes: 2,
      topic: "日常生活",
      hsk: 2,
      body: "今天早上，我起得很早。天还没有完全亮。\n\n我走到楼下的早餐店。老板正在煮豆浆。豆浆很热，也很香。\n\n我坐在门口，慢慢地喝。街上有人骑车去上班。\n\n我想，新的一天开始了。",
      createdAt: 1,
    },
    {
      id: "sample-rain",
      title: "雨里的车站",
      image: cover(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
        <rect width="800" height="800" fill="#d9c7ae"/>
        <rect x="210" y="180" width="380" height="300" fill="#243044"/>
        <rect x="240" y="210" width="150" height="110" fill="#f2c56b"/>
        <rect x="420" y="210" width="140" height="110" fill="#e7b45a"/>
        <path d="M180 140l20 520M280 100l20 560M390 150l16 500M500 90l18 560M610 140l16 500" fill="none" stroke="#8d6b4a" stroke-width="6" opacity="0.7"/>
      </svg>`),
      minutes: 3,
      topic: "旅行",
      hsk: 4,
      body: "火车晚点了四十分钟。候车室里人很多，空气又湿又闷。\n\n我站在窗边看雨。雨点打在玻璃上，把外面的路灯拉成一条一条的光。\n\n旁边的阿姨拿出一个苹果，分给我一半。她说她也是第一次来这座城市。\n\n火车终于进站的时候，我们一起站起来。我忽然觉得，旅行最有意思的部分，往往发生在还没有出发的时候。",
      createdAt: 2,
    },
  ];
}

function readLocalStories() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (Array.isArray(parsed)) return parsed.filter(isStory);
  } catch {
    return [];
  }
  return [];
}

function rememberLocal(stories) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(stories));
  localStorage.setItem(SEEDED_KEY, "1");
}

function loadStories() {
  let stories = usingSharedFile ? storyCache : readLocalStories();
  if (!usingSharedFile && !localStorage.getItem(SEEDED_KEY)) {
    const known = new Set(stories.map((story) => story.id));
    stories = [...samples().filter((story) => !known.has(story.id)), ...stories];
    rememberLocal(stories);
  }
  return [...stories].sort((a, b) => b.createdAt - a.createdAt);
}

async function saveShared(stories) {
  const response = await fetch(SHARED_API, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stories }),
  });
  if (!response.ok) throw new Error("save");
}

async function connectSharedStories() {
  let response;
  try {
    response = await fetch(SHARED_API, { cache: "no-store" });
  } catch {
    return;
  }
  if (!response.ok) return;
  const data = await response.json();
  const local = readLocalStories();
  let remote = data?.stories;
  if (!Array.isArray(remote)) {
    const known = new Set();
    remote = [];
    for (const story of [...samples(), ...local]) {
      if (known.has(story.id)) continue;
      known.add(story.id);
      remote.push(story);
    }
    await saveShared(remote);
  } else if (!localStorage.getItem("muc-shared-migrated")) {
    const known = new Set(remote.map((story) => story.id));
    const extras = local.filter((story) => !known.has(story.id));
    if (extras.length) {
      remote = [...remote, ...extras];
      await saveShared(remote);
    }
  }
  localStorage.setItem("muc-shared-migrated", "1");
  storyCache = remote.filter(isStory);
  rememberLocal(storyCache);
  usingSharedFile = true;
}

function isStory(story) {
  return (
    story &&
    typeof story.id === "string" &&
    typeof story.title === "string" &&
    typeof story.body === "string"
  );
}

function persist(stories) {
  const next = stories.filter(isStory);
  if (usingSharedFile) {
    storyCache = next;
    rememberLocal(next);
    return saveShared(next);
  }
  rememberLocal(next);
  return Promise.resolve();
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function route() {
  const raw = (location.hash || "#/").replace(/^#/, "");
  const [path, query = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  return { parts, params: new URLSearchParams(query) };
}

function setNav(name) {
  document.querySelectorAll("[data-nav]").forEach((link) => {
    if (link.dataset.nav === name) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

const wordSegmenter = typeof Intl !== "undefined" && Intl.Segmenter
  ? new Intl.Segmenter("zh-Hans", { granularity: "word" })
  : null;
const translations = new Map();
let lookupToken = 0;
let lookupAnchor = null;

function hanCount(text) {
  return (text.match(/\p{Script=Han}/gu) || []).length;
}

function rubyChars(text) {
  const chars = Array.from(text);
  let readings = chars;
  try {
    const next = window.pinyinPro?.pinyin(text, { type: "array", toneType: "symbol" });
    if (Array.isArray(next) && next.length === chars.length) readings = next;
  } catch {
    readings = chars;
  }
  return chars
    .map((char, index) => {
      const reading = readings[index];
      if (!showPinyin || !reading || reading === char || !/\p{Script=Han}/u.test(char)) return esc(char);
      return `<ruby>${esc(char)}<rt>${esc(reading)}</rt></ruby>`;
    })
    .join("");
}

function annotate(text, clickable) {
  return text
    .split("\n")
    .map((line) => annotateLine(line, clickable))
    .join("<br>");
}

function annotateLine(line, clickable) {
  const parts = wordSegmenter ? [...wordSegmenter.segment(line)] : [{ segment: line }];
  return parts
    .map((part) => {
      const value = part.segment;
      if (!value) return "";
      const hans = hanCount(value);
      if (!hans) {
        const gap = /[。！？!?…]/.test(value) ? '<span class="sentence-gap"></span>' : "";
        return `${esc(value)}${gap}`;
      }
      const compound = hans > 1;
      const inner = rubyChars(value);
      const classes = `word${compound ? " compound" : ""}`;
      if (!clickable) return `<span class="${classes}">${inner}</span>`;
      return `<button type="button" class="${classes}" data-word="${esc(value)}">${inner}</button>`;
    })
    .join("");
}

function storyHtml(body, clickable = true) {
  return body
    .trim()
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${annotate(paragraph, clickable)}</p>`)
    .join("");
}

function googleQuery(word) {
  return `${word} dịch`;
}

function googleLookupUrl(word) {
  return `https://www.google.com/search?q=${encodeURIComponent(googleQuery(word))}`;
}

function closeLookup() {
  const panel = document.getElementById("lookup");
  if (!panel || panel.hidden) return;
  panel.hidden = true;
  lookupToken += 1;
  lookupAnchor = null;
}

function placeLookup(anchor) {
  const panel = document.getElementById("lookup");
  const rect = anchor.getBoundingClientRect();
  const gap = 8;
  panel.hidden = false;
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  let left = rect.left;
  let top = rect.bottom + gap;
  if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12;
  if (left < 12) left = 12;
  if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - gap);
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
}

async function translateWord(word) {
  if (translations.has(word)) return translations.get(word);
  const response = await fetch(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=zh-CN|vi`
  );
  if (!response.ok) throw new Error("translate");
  const data = await response.json();
  let text = data?.responseData?.translatedText?.trim() || "";
  if (!text || text === word || /MYMEMORY WARNING/i.test(text)) return "";
  text = text.charAt(0).toLocaleUpperCase("vi") + text.slice(1);
  translations.set(word, text);
  return text;
}

function openLookup(anchor) {
  const word = anchor.dataset.word;
  if (!word) return;
  const panel = document.getElementById("lookup");
  const token = ++lookupToken;
  lookupAnchor = anchor;
  document.getElementById("lookup-word").textContent = word;
  let pinyin = "";
  try {
    const syllables = window.pinyinPro?.pinyin(word, { type: "array", toneType: "symbol" });
    if (Array.isArray(syllables)) pinyin = syllables.join(" ");
  } catch {
    pinyin = "";
  }
  document.getElementById("lookup-py").textContent = pinyin;
  document.getElementById("lookup-vi").textContent = "Đang dịch…";
  document.getElementById("lookup-google").href = googleLookupUrl(word);
  placeLookup(anchor);
  translateWord(word)
    .then((text) => {
      if (token !== lookupToken) return;
      document.getElementById("lookup-vi").textContent = text || "Chưa có nghĩa sẵn. Hãy chép và mở Google.";
    })
    .catch(() => {
      if (token !== lookupToken) return;
      document.getElementById("lookup-vi").textContent = "Không dịch được lúc này. Hãy chép và mở Google.";
    });
}

function syncPinyinToggle() {
  document.body.classList.toggle("pinyin", showPinyin);
  const button = document.getElementById("pinyin-toggle");
  if (!button) return;
  button.setAttribute("aria-pressed", showPinyin ? "true" : "false");
}

function refreshPinyinPreview() {
  const node = document.getElementById("pinyin-preview");
  const body = document.getElementById("body");
  if (!node || !body) return;
  const text = body.value.trim();
  if (!showPinyin || !/\p{Script=Han}/u.test(text)) {
    node.hidden = true;
    node.replaceChildren();
    return;
  }
  node.hidden = false;
  node.innerHTML = storyHtml(text);
}

function excerpt(body) {
  const flat = body.replace(/\s+/g, "");
  return flat.length > 42 ? `${flat.slice(0, 42)}…` : flat;
}

function topicsOf(stories) {
  return [...new Set(stories.map((story) => story.topic).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "zh")
  );
}

function readingHint(body) {
  const chars = body.replace(/\s/g, "").length;
  if (!chars) return "";
  const slow = Math.max(1, Math.round(chars / 140));
  const fast = Math.max(1, Math.round(chars / 260));
  const range = slow === fast ? `${slow} phút` : `${fast}–${slow} phút`;
  return `Đoạn này khoảng ${chars} chữ. Người học thường đọc hết trong ${range}.`;
}

function render() {
  closeLookup();
  const { parts, params } = route();
  const main = document.getElementById("main");
  const stories = loadStories();
  syncPinyinToggle();
  const routeKey = parts.join("/");
  if (routeKey !== activeRoute) {
    pendingImage = null;
    confirmDelete = false;
    activeRoute = routeKey;
  }
  if (!parts[0]) libraryHash = location.hash || "#/";

  if (parts[0] === "new" || parts[0] === "edit") {
    const editing = parts[0] === "edit" ? stories.find((story) => story.id === parts[1]) : null;
    if (parts[0] === "edit" && !editing) {
      location.hash = "#/";
      return;
    }
    setNav("write");
    document.title = editing ? "Sửa truyện — Mực" : "Viết truyện — Mực";
    main.innerHTML = composer(editing, stories);
    bindComposer(editing);
    return;
  }

  if (parts[0] === "read") {
    const story = stories.find((item) => item.id === parts[1]);
    setNav("library");
    if (!story) {
      document.title = "Không thấy truyện — Mực";
      main.innerHTML = `<section class="empty"><h1>Không thấy truyện này</h1><p>Có thể nó đã bị xoá trên máy này.</p><a class="button" href="#/">Về thư viện</a></section>`;
      return;
    }
    document.title = `${story.title} — Mực`;
    main.innerHTML = reader(story);
    bindReader(story);
    return;
  }

  setNav("library");
  document.title = "Mực — truyện tiếng Trung";
  const hsk = params.get("hsk") || "";
  const topic = params.get("topic") || "";
  const filtered = stories.filter((story) => {
    if (hsk && String(story.hsk) !== hsk) return false;
    if (topic && story.topic !== topic) return false;
    return true;
  });
  main.innerHTML = library(stories, filtered, hsk, topic);
  bindLibrary();
}

function library(stories, filtered, hsk, topic) {
  const topicOptions = topicsOf(stories)
    .map((item) => `<option value="${esc(item)}" ${item === topic ? "selected" : ""}>${esc(item)}</option>`)
    .join("");
  const hskOptions = HSK_LEVELS.map(
    (level) => `<option value="${level}" ${String(level) === hsk ? "selected" : ""}>HSK ${level}</option>`
  ).join("");

  let list = "";
  if (!stories.length) {
    list = `<section class="empty"><p>Chưa có truyện nào trong thư viện.</p><a class="button" href="#/new">Viết truyện đầu tiên</a></section>`;
  } else if (!filtered.length) {
    list = `<section class="empty"><p>Không có truyện nào khớp bộ lọc này.</p><button class="button quiet" type="button" id="clear-filters">Xoá bộ lọc</button></section>`;
  } else {
    list = `<div class="catalog">${filtered
      .map(
        (story) => `<article class="entry">
          <a class="entry-link" href="#/read/${esc(story.id)}">
            <img src="${story.image}" alt="">
            <div>
              <h2 lang="zh-Hans">${annotate(story.title, false)}</h2>
              <p class="meta"><span class="hsk-tag">HSK ${esc(story.hsk)}</span> · ${annotate(story.topic, false)} · ${esc(story.minutes)} phút</p>
              <p class="excerpt" lang="zh-Hans">${annotate(excerpt(story.body), false)}</p>
            </div>
          </a>
        </article>`
      )
      .join("")}</div>`;
  }

  return `<section>
    <h1>Thư viện</h1>
    <div class="filters">
      <label class="field">Trình độ HSK
        <select id="filter-hsk">
          <option value="">Tất cả</option>
          ${hskOptions}
        </select>
      </label>
      <label class="field">Chủ đề
        <select id="filter-topic">
          <option value="">Tất cả chủ đề</option>
          ${topicOptions}
        </select>
      </label>
    </div>
    <p class="count-line">${filtered.length} truyện</p>
    ${list}
    <p class="storage-note">${
      usingSharedFile
        ? "Mọi trình duyệt mở trang này đều thấy cùng thư viện."
        : "Chưa nối được file dùng chung. Truyện mới chỉ thấy trong trình duyệt này."
    }</p>
  </section>`;
}

function bindLibrary() {
  const hsk = document.getElementById("filter-hsk");
  const topic = document.getElementById("filter-topic");
  const apply = () => {
    const params = new URLSearchParams();
    if (hsk.value) params.set("hsk", hsk.value);
    if (topic.value) params.set("topic", topic.value);
    const query = params.toString();
    location.hash = query ? `#/?${query}` : "#/";
  };
  hsk.addEventListener("change", apply);
  topic.addEventListener("change", apply);
  document.getElementById("clear-filters")?.addEventListener("click", () => {
    location.hash = "#/";
  });
}

function reader(story) {
  const removeLabel = confirmDelete ? "Xoá hẳn truyện này" : "Xoá truyện";
  return `<article class="reader">
    <a class="back" href="${esc(libraryHash)}">Về thư viện</a>
    <figure class="reader-figure">
      <img src="${story.image}" alt="${esc(story.title)}">
    </figure>
    <h1 lang="zh-Hans">${annotate(story.title, true)}</h1>
    <div class="reader-tools">
      <p class="meta"><span class="hsk-tag">HSK ${esc(story.hsk)}</span> · ${annotate(story.topic, true)} · ${esc(story.minutes)} phút đọc</p>
      <p class="meta">
        <a class="text" href="#/edit/${esc(story.id)}">Sửa</a>
        ·
        <button class="text danger" type="button" id="delete-story">${removeLabel}</button>
      </p>
    </div>
    <div class="story" lang="zh-Hans">${storyHtml(story.body)}</div>
    <p class="storage-note">Bấm một từ để dịch. Từ có gạch chân là từ ghép.</p>
  </article>`;
}

function bindReader(story) {
  document.getElementById("delete-story").addEventListener("click", () => {
    if (!confirmDelete) {
      confirmDelete = true;
      render();
      return;
    }
    const next = loadStories().filter((item) => item.id !== story.id);
    persist(next)
      .then(() => {
        confirmDelete = false;
        location.hash = "#/";
      })
      .catch(() => {
        confirmDelete = false;
        const note = document.querySelector(".storage-note");
        if (note) note.textContent = "Không lưu được vào file dùng chung. Hãy thử lại.";
      });
  });
}

function composer(editing, stories) {
  const value = editing || {
    title: "",
    minutes: "",
    topic: "",
    hsk: "",
    body: "",
    image: "",
  };
  const image = pendingImage || value.image || "";
  const options = [...new Set([...TOPIC_SUGGESTIONS, ...topicsOf(stories)])]
    .map((topic) => `<option value="${esc(topic)}"></option>`)
    .join("");
  const hskOptions = HSK_LEVELS.map(
    (level) => `<option value="${level}" ${String(value.hsk) === String(level) ? "selected" : ""}>HSK ${level}</option>`
  ).join("");

  return `<form class="composer" id="story-form" novalidate>
    <h1>${editing ? "Sửa truyện" : "Viết truyện mới"}</h1>
    <label class="field">Tiêu đề
      <input class="title-input" id="title" name="title" type="text" maxlength="80" required value="${esc(value.title)}" placeholder="早上的豆浆">
    </label>
    <div class="field">Hình ảnh
      <label class="drop" id="drop">
        ${image ? `<img class="preview" alt="Ảnh bìa đã chọn" src="${image}">` : `<strong>Chọn ảnh bìa</strong><span>JPG hoặc PNG. Ảnh được thu nhỏ trước khi lưu.</span>`}
        <input id="image" type="file" accept="image/*">
      </label>
      <p class="error" id="image-error" hidden></p>
    </div>
    <div class="trio">
      <label class="field">Thời gian đọc ước lượng
        <span class="minute">
          <input id="minutes" name="minutes" type="number" min="1" max="240" inputmode="numeric" required value="${esc(value.minutes)}">
          <span>phút</span>
        </span>
      </label>
      <label class="field">Trình độ HSK
        <select id="hsk" name="hsk" required>
          <option value="">Chọn mức</option>
          ${hskOptions}
        </select>
      </label>
      <label class="field">Chủ đề
        <input id="topic" name="topic" type="text" list="topic-list" maxlength="40" required value="${esc(value.topic)}" placeholder="旅行">
        <datalist id="topic-list">${options}</datalist>
      </label>
    </div>
    <label class="field">Nội dung truyện
      <textarea id="body" name="body" required placeholder="Viết truyện tiếng Trung ở đây. Xuống dòng hai lần để tách đoạn.">${esc(value.body)}</textarea>
    </label>
    <p class="hint" id="hint">${esc(readingHint(value.body))}</p>
    <div class="pinyin-preview" id="pinyin-preview" hidden></div>
    <p class="error" id="form-error" hidden></p>
    <div class="form-actions">
      <button class="button" type="submit">${editing ? "Lưu và đọc lại" : "Lưu và mở bài đọc"}</button>
      <a class="text" href="${editing ? `#/read/${esc(editing.id)}` : "#/"}">Huỷ</a>
    </div>
  </form>`;
}

function showError(id, message) {
  const node = document.getElementById(id);
  node.hidden = !message;
  node.textContent = message || "";
}

function bindComposer(editing) {
  const form = document.getElementById("story-form");
  const file = document.getElementById("image");
  const drop = document.getElementById("drop");
  const body = document.getElementById("body");
  const hint = document.getElementById("hint");

  body.addEventListener("input", () => {
    hint.textContent = readingHint(body.value);
    refreshPinyinPreview();
  });
  refreshPinyinPreview();
  form.addEventListener("input", () => showError("form-error", ""));
  form.addEventListener("change", () => showError("form-error", ""));

  const takeFile = async (picked) => {
    showError("image-error", "");
    if (!picked) return;
    if (!picked.type.startsWith("image/")) {
      showError("image-error", "Hãy chọn một file ảnh.");
      return;
    }
    try {
      pendingImage = await shrinkImage(picked);
      const preview = drop.querySelector("img") || document.createElement("img");
      preview.className = "preview";
      preview.alt = "Ảnh bìa đã chọn";
      preview.src = pendingImage;
      drop.replaceChildren(preview, file);
    } catch {
      showError("image-error", "Không đọc được ảnh này. Hãy thử ảnh khác.");
    }
  };

  file.addEventListener("change", () => takeFile(file.files[0]));
  ["dragenter", "dragover"].forEach((name) => {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.add("over");
    });
  });
  ["dragleave", "drop"].forEach((name) => {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.remove("over");
    });
  });
  drop.addEventListener("drop", (event) => takeFile(event.dataTransfer.files[0]));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const title = document.getElementById("title").value.trim();
    const minutes = Number(document.getElementById("minutes").value);
    const hsk = Number(document.getElementById("hsk").value);
    const topic = document.getElementById("topic").value.trim();
    const text = body.value.trim();
    const image = pendingImage || editing?.image || "";
    const problems = [];
    if (!title) problems.push("Điền tiêu đề.");
    if (!image) problems.push("Chọn một hình ảnh.");
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) problems.push("Thời gian đọc là số phút từ 1 đến 240.");
    if (!HSK_LEVELS.includes(hsk)) problems.push("Chọn trình độ HSK.");
    if (!topic) problems.push("Điền chủ đề.");
    if (text.length < 10) problems.push("Nội dung truyện còn quá ngắn.");
    if (problems.length) {
      showError("form-error", problems[0]);
      return;
    }
    const stories = loadStories().filter((story) => story.id !== editing?.id);
    const story = {
      id: editing?.id || crypto.randomUUID(),
      title,
      image,
      minutes,
      topic,
      hsk,
      body: text,
      createdAt: editing?.createdAt || Date.now(),
    };
    try {
      await persist([story, ...stories]);
    } catch {
      showError("form-error", "Không lưu được. Ảnh có thể quá lớn, hoặc server trên máy chưa chạy.");
      return;
    }
    pendingImage = null;
    location.hash = `#/read/${story.id}`;
  });
}

function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 1400;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#f6f0e6";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    img.src = url;
  });
}

function togglePinyin() {
  showPinyin = !showPinyin;
  localStorage.setItem("muc-pinyin", showPinyin ? "1" : "0");
  syncPinyinToggle();
  if (document.getElementById("story-form")) {
    refreshPinyinPreview();
    return;
  }
  render();
}

function boot() {
  const button = document.getElementById("pinyin-toggle");
  button.addEventListener("click", togglePinyin);
  document.addEventListener("click", (event) => {
    const word = event.target.closest("button.word");
    if (word) {
      event.preventDefault();
      openLookup(word);
      return;
    }
    if (!event.target.closest("#lookup")) closeLookup();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeLookup();
  });
  document.getElementById("lookup-close").addEventListener("click", closeLookup);
  document.getElementById("lookup-google").addEventListener("click", (event) => {
    event.preventDefault();
    const word = document.getElementById("lookup-word").textContent;
    const url = event.currentTarget.href;
    navigator.clipboard.writeText(googleQuery(word)).catch(() => {});
    window.open(url, "_blank", "noopener");
  });
  syncPinyinToggle();
  connectSharedStories().finally(() => {
    if (!location.hash) location.hash = "#/";
    else render();
  });
}

window.addEventListener("hashchange", render);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
