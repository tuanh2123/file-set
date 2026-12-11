import {
  REPO_CONFIG,
  base64ToUint8Array,
  base64ToUtf8String,
  createGitHubFolder,
  deleteFileItem,
  getFileItem,
  listContents,
  normalizeRepoPath,
  putFileContent,
  uint8ArrayToBase64,
  utf8StringToBase64
} from "./github-api.js";
import {
  extractZipEntryText,
  inspectZipEntries
} from "./zip-crypto.js";
import { mountWhales } from "./whale-art.js";

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "html", "htm", "css", "js", "mjs", "cjs",
  "json", "xml", "svg", "csv", "yml", "yaml", "log", "sh", "py", "ts"
]);

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg"]);
const TOKEN_ZIP_REPO_PATH = "token/1/2/3/4/5/6/7/8/9/10/token.zip";
const TOKEN_STORAGE_KEY = "cloudfiles_saved_token_v1";

function loadSavedToken() {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return { token: "", label: "" };
    const parsed = JSON.parse(raw);
    return {
      token: String(parsed?.token || ""),
      label: String(parsed?.label || "Đã lưu")
    };
  } catch {
    return { token: "", label: "" };
  }
}

function saveTokenToStorage(token, label) {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify({ token, label }));
  } catch {
    // bỏ qua nếu trình duyệt chặn lưu trữ
  }
}

function clearTokenFromStorage() {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // bỏ qua
  }
}

const initialToken = loadSavedToken();

const state = {
  token: initialToken.token,
  tokenLabel: initialToken.label,
  githubReachable: false,
  currentPath: REPO_CONFIG.rootPath,
  items: [],
  searchQuery: "",
  editingFile: null,
  pendingZip: null,
  uploadQueue: []
};

const els = {
  btnBack: document.getElementById("btnBack"),
  btnRefresh: document.getElementById("btnRefresh"),
  btnMenu: document.getElementById("btnMenu"),
  currentPathLabel: document.getElementById("currentPathLabel"),
  tokenStatusBadge: document.getElementById("tokenStatusBadge"),
  githubStatusBadge: document.getElementById("githubStatusBadge"),
  btnLoadTokenQuick: document.getElementById("btnLoadTokenQuick"),
  btnDownloadTokenZipQuick: document.getElementById("btnDownloadTokenZipQuick"),
  searchInput: document.getElementById("searchInput"),
  btnClearSearch: document.getElementById("btnClearSearch"),
  btnUploadTrigger: document.getElementById("btnUploadTrigger"),
  btnNewFolderTrigger: document.getElementById("btnNewFolderTrigger"),
  btnNewFileTrigger: document.getElementById("btnNewFileTrigger"),
  fileInput: document.getElementById("fileInput"),
  tokenFileInput: document.getElementById("tokenFileInput"),
  breadcrumbBar: document.getElementById("breadcrumbBar"),
  tokenPromptBanner: document.getElementById("tokenPromptBanner"),
  btnSelectTokenFromBanner: document.getElementById("btnSelectTokenFromBanner"),
  btnDownloadZipFromBanner: document.getElementById("btnDownloadZipFromBanner"),
  loadingState: document.getElementById("loadingState"),
  loadingText: document.getElementById("loadingText"),
  emptyState: document.getElementById("emptyState"),
  emptyTitle: document.getElementById("emptyTitle"),
  emptyDesc: document.getElementById("emptyDesc"),
  fileList: document.getElementById("fileList"),
  drawerBackdrop: document.getElementById("drawerBackdrop"),
  navDrawer: document.getElementById("navDrawer"),
  btnCloseDrawer: document.getElementById("btnCloseDrawer"),
  navRootDir: document.getElementById("navRootDir"),
  navPickTokenFile: document.getElementById("navPickTokenFile"),
  navDownloadTokenZip: document.getElementById("navDownloadTokenZip"),
  navClearToken: document.getElementById("navClearToken"),
  navRefreshList: document.getElementById("navRefreshList"),
  unlockZipModal: document.getElementById("unlockZipModal"),
  unlockZipFileName: document.getElementById("unlockZipFileName"),
  unlockZipForm: document.getElementById("unlockZipForm"),
  unlockZipPasswordInput: document.getElementById("unlockZipPasswordInput"),
  uploadModal: document.getElementById("uploadModal"),
  uploadModalForm: document.getElementById("uploadModalForm"),
  btnPickUploadFiles: document.getElementById("btnPickUploadFiles"),
  uploadSelectedSummary: document.getElementById("uploadSelectedSummary"),
  uploadScanTableBody: document.getElementById("uploadScanTableBody"),
  btnClearScanLog: document.getElementById("btnClearScanLog"),
  uploadScanLog: document.getElementById("uploadScanLog"),
  btnConfirmUploadScan: document.getElementById("btnConfirmUploadScan"),
  folderModal: document.getElementById("folderModal"),
  folderForm: document.getElementById("folderForm"),
  folderNameInput: document.getElementById("folderNameInput"),
  editorModal: document.getElementById("editorModal"),
  editorModalTitle: document.getElementById("editorModalTitle"),
  editorForm: document.getElementById("editorForm"),
  editorFileNameInput: document.getElementById("editorFileNameInput"),
  editorContentTextarea: document.getElementById("editorContentTextarea"),
  previewModal: document.getElementById("previewModal"),
  previewModalTitle: document.getElementById("previewModalTitle"),
  previewBody: document.getElementById("previewBody"),
  btnPreviewDownload: document.getElementById("btnPreviewDownload"),
  toastContainer: document.getElementById("toastContainer")
};

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3800);
}

function setLoading(isLoading, text = "Đang tải dữ liệu...") {
  els.loadingText.textContent = text;
  els.loadingState.classList.toggle("hidden", !isLoading);
  if (isLoading) {
    els.emptyState.classList.add("hidden");
  }
}

function updateStatusBadges() {
  if (state.token) {
    els.tokenStatusBadge.className = "status-pill status-ok";
    els.tokenStatusBadge.innerHTML = `<span class="status-dot"></span><span>Token: ${state.tokenLabel || "Đã nạp"}</span>`;
    els.tokenPromptBanner.classList.add("hidden");
  } else {
    els.tokenStatusBadge.className = "status-pill status-pending";
    els.tokenStatusBadge.innerHTML = `<span class="status-dot"></span><span>Token: Chưa nạp</span>`;
    els.tokenPromptBanner.classList.remove("hidden");
  }

  if (state.githubReachable) {
    els.githubStatusBadge.className = "status-pill status-ok";
    els.githubStatusBadge.innerHTML = `<span class="status-dot"></span><span>GitHub: ${state.token ? "Đã kết nối (Ghi)" : "Đã kết nối (Xem)"}</span>`;
  } else {
    els.githubStatusBadge.className = "status-pill status-err";
    els.githubStatusBadge.innerHTML = `<span class="status-dot"></span><span>GitHub: Lỗi kết nối</span>`;
  }
}

function formatFileSize(bytes) {
  if (typeof bytes !== "number" || Number.isNaN(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function getExtension(filename) {
  const parts = String(filename || "").split(".");
  return parts.length > 1 ? parts.pop().toLowerCase() : "";
}

function isEditableTextFile(filename) {
  const ext = getExtension(filename);
  return TEXT_EXTENSIONS.has(ext) || ext === "";
}

function openModal(modalEl) {
  modalEl.classList.remove("hidden");
}

function closeModal(modalEl) {
  modalEl.classList.add("hidden");
}

function openDrawer() {
  els.drawerBackdrop.classList.remove("hidden");
  els.navDrawer.classList.add("open");
}

function closeDrawer() {
  els.drawerBackdrop.classList.add("hidden");
  els.navDrawer.classList.remove("open");
}

function triggerTokenFilePicker() {
  els.tokenFileInput.value = "";
  els.tokenFileInput.click();
}

async function handleDownloadTokenFromWebsite() {
  const candidates = [
    TOKEN_ZIP_REPO_PATH,
    `${REPO_CONFIG.rootPath}/${TOKEN_ZIP_REPO_PATH}`,
    "token/1/2/3/4/5/6/7/8/9/10/token.txt",
    `${REPO_CONFIG.rootPath}/token.zip`,
    `${REPO_CONFIG.rootPath}/token.txt`,
    "token.zip",
    "token.txt"
  ];

  setLoading(true, "Đang tải token.zip từ website...");
  try {
    let found = null;
    for (const candidatePath of candidates) {
      try {
        const item = await getFileItem({ path: candidatePath, token: state.token });
        if (item && item.content) {
          found = item;
          break;
        }
      } catch {
        // thử đường dẫn tiếp theo
      }
    }

    if (!found) {
      throw new Error(`Không tìm thấy tệp tại ${TOKEN_ZIP_REPO_PATH}.`);
    }

    const bytes = base64ToUint8Array(found.content);
    const isZip = found.name.toLowerCase().endsWith(".zip");
    const blob = new Blob([bytes], { type: isZip ? "application/zip" : "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = found.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);

    showToast(`Đã tải "${found.name}" (${found.path}) về máy.`, "success");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    setLoading(false);
  }
}

function extractTokenFromText(rawText) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    const match = line.match(/(github_pat_[A-Za-z0-9_]+|ghp_[A-Za-z0-9]+|gho_[A-Za-z0-9]+|ghu_[A-Za-z0-9]+|ghs_[A-Za-z0-9]+)/);
    if (match) return match[1];
    if (/token\s*[:=]/i.test(line)) {
      const val = line.split(/[:=]/).slice(1).join(":").trim().replace(/^["']|["']$/g, "");
      if (val) return val;
    }
  }
  return lines[0] ? lines[0].replace(/^["']|["']$/g, "") : "";
}

async function applyExtractedToken(rawText, label) {
  const token = extractTokenFromText(rawText);
  if (!token) {
    throw new Error("Không tìm thấy GitHub Token hợp lệ bên trong tệp.");
  }
  state.token = token;
  state.tokenLabel = label;
  saveTokenToStorage(token, label);
  updateStatusBadges();
  showToast(`Đã nạp token từ "${label}" lên website.`, "success");
  await loadCurrentDirectory();
}

async function handleTokenFileSelected(file) {
  if (!file) return;
  try {
    const buffer = await file.arrayBuffer();
    const head = new Uint8Array(buffer.slice(0, 4));
    const isZipMagic = head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05);

    if (isZipMagic || file.name.toLowerCase().endsWith(".zip")) {
      const entries = inspectZipEntries(buffer);
      const candidateEntries = entries.filter((e) => !e.fileName.endsWith("/") && !e.fileName.startsWith("__MACOSX/"));
      if (candidateEntries.length === 0) {
        showToast("Tệp ZIP không chứa file nào.", "error");
        return;
      }

      const txtEntry =
        candidateEntries.find((e) => e.fileName.toLowerCase().endsWith(".txt")) ||
        candidateEntries[0];

      if (!txtEntry.encrypted) {
        const text = await extractZipEntryText(buffer, txtEntry, "");
        await applyExtractedToken(text, `${file.name} (${txtEntry.fileName})`);
        return;
      }

      state.pendingZip = {
        buffer,
        fileName: file.name,
        entry: txtEntry
      };
      els.unlockZipFileName.innerHTML = `Tệp: <strong>${file.name}</strong> → <code>${txtEntry.fileName}</code>`;
      els.unlockZipPasswordInput.value = "";
      els.unlockZipPasswordInput.type = "password";
      openModal(els.unlockZipModal);
      setTimeout(() => els.unlockZipPasswordInput.focus(), 60);
      return;
    }

    const text = new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(buffer));
    await applyExtractedToken(text, file.name);
  } catch (err) {
    showToast(`Lỗi đọc tệp: ${err.message}`, "error");
  }
}

async function handleUnlockZipSubmit(e) {
  e.preventDefault();
  if (!state.pendingZip) return;

  const password = els.unlockZipPasswordInput.value;
  try {
    const text = await extractZipEntryText(
      state.pendingZip.buffer,
      state.pendingZip.entry,
      password
    );
    const label = `${state.pendingZip.fileName} (${state.pendingZip.entry.fileName})`;
    state.pendingZip = null;
    els.unlockZipPasswordInput.value = "";
    closeModal(els.unlockZipModal);
    await applyExtractedToken(text, label);
  } catch (err) {
    showToast(err.message, "error");
  }
}

function ensureTokenOrPrompt() {
  if (state.token) return true;
  showToast("Vui lòng nạp tệp token (.zip hoặc .txt) lên website trước.", "info");
  triggerTokenFilePicker();
  return false;
}

function renderBreadcrumb() {
  const rootPath = normalizeRepoPath(REPO_CONFIG.rootPath);
  const current = normalizeRepoPath(state.currentPath);
  els.currentPathLabel.textContent = `${current}/`;

  const relative = current.startsWith(rootPath) ? current.slice(rootPath.length).replace(/^\/+/, "") : current;
  const parts = relative ? relative.split("/").filter(Boolean) : [];

  els.breadcrumbBar.innerHTML = "";

  const rootBtn = document.createElement("button");
  rootBtn.type = "button";
  rootBtn.className = "crumb-btn";
  rootBtn.textContent = rootPath;
  rootBtn.addEventListener("click", () => navigateTo(rootPath));
  els.breadcrumbBar.appendChild(rootBtn);

  let acc = rootPath;
  for (const part of parts) {
    const sep = document.createElement("span");
    sep.className = "crumb-sep";
    sep.textContent = "/";
    els.breadcrumbBar.appendChild(sep);

    acc = `${acc}/${part}`;
    const targetPath = acc;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "crumb-btn";
    btn.textContent = part;
    btn.addEventListener("click", () => navigateTo(targetPath));
    els.breadcrumbBar.appendChild(btn);
  }
}

function navigateTo(nextPath) {
  const normalized = normalizeRepoPath(nextPath);
  const rootPath = normalizeRepoPath(REPO_CONFIG.rootPath);
  state.currentPath = normalized.startsWith(rootPath) ? normalized : rootPath;
  state.searchQuery = "";
  els.searchInput.value = "";
  els.btnClearSearch.classList.add("hidden");
  loadCurrentDirectory();
}

function navigateBack() {
  const rootPath = normalizeRepoPath(REPO_CONFIG.rootPath);
  const current = normalizeRepoPath(state.currentPath);
  if (current === rootPath) {
    showToast("Bạn đang ở thư mục gốc file/.", "info");
    return;
  }
  const parent = current.split("/").slice(0, -1).join("/");
  navigateTo(parent.startsWith(rootPath) ? parent : rootPath);
}

async function loadCurrentDirectory() {
  renderBreadcrumb();
  setLoading(true, "Đang tải danh sách từ GitHub...");
  els.fileList.innerHTML = "";

  try {
    const rawItems = await listContents({
      path: state.currentPath,
      token: state.token
    });

    state.githubReachable = true;
    updateStatusBadges();

    const visibleItems = rawItems.filter((item) => item.name !== ".gitkeep");
    visibleItems.sort((a, b) => {
      if (a.type === b.type) return a.name.localeCompare(b.name, "vi");
      return a.type === "dir" ? -1 : 1;
    });

    state.items = visibleItems;
    renderFileList();
  } catch (err) {
    state.githubReachable = false;
    updateStatusBadges();
    state.items = [];
    renderFileList();
    showToast(err.message, "error");
  } finally {
    setLoading(false);
  }
}

function renderFileList() {
  const query = state.searchQuery.trim().toLowerCase();
  const filtered = query
    ? state.items.filter((item) => item.name.toLowerCase().includes(query))
    : state.items;

  els.fileList.innerHTML = "";

  if (filtered.length === 0) {
    els.emptyState.classList.remove("hidden");
    if (query) {
      els.emptyTitle.textContent = "Không tìm thấy kết quả";
      els.emptyDesc.textContent = `Không có file hoặc thư mục nào khớp với "${state.searchQuery}".`;
    } else {
      els.emptyTitle.textContent = "Thư mục trống";
      els.emptyDesc.textContent = "Nhấn + Upload hoặc File mới để tải dữ liệu lên thư mục này.";
    }
    return;
  }

  els.emptyState.classList.add("hidden");

  for (const item of filtered) {
    const isDir = item.type === "dir";
    const ext = getExtension(item.name);

    const li = document.createElement("li");
    li.className = "file-item";

    const mainRow = document.createElement("div");
    mainRow.className = "file-item-main";

    const icon = document.createElement("div");
    icon.className = `file-type-icon ${isDir ? "folder" : ""}`;
    icon.textContent = isDir ? "📁" : ext || "FILE";

    const meta = document.createElement("div");
    meta.className = "file-meta";

    const title = document.createElement("p");
    title.className = "file-name";
    title.textContent = item.name;

    const sub = document.createElement("p");
    sub.className = "file-sub";
    sub.textContent = isDir ? "Thư mục" : `${formatFileSize(item.size)} · ${item.path}`;

    meta.appendChild(title);
    meta.appendChild(sub);
    mainRow.appendChild(icon);
    mainRow.appendChild(meta);

    mainRow.addEventListener("click", () => {
      if (isDir) navigateTo(item.path);
      else handlePreviewFile(item);
    });

    const actions = document.createElement("div");
    actions.className = "file-actions";

    if (isDir) {
      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "btn btn-secondary btn-sm";
      openBtn.textContent = "Mở thư mục";
      openBtn.addEventListener("click", () => navigateTo(item.path));
      actions.appendChild(openBtn);

      const delDirBtn = document.createElement("button");
      delDirBtn.type = "button";
      delDirBtn.className = "btn btn-danger btn-sm";
      delDirBtn.textContent = "Xóa";
      delDirBtn.addEventListener("click", () => handleDeleteFolder(item));
      actions.appendChild(delDirBtn);
    } else {
      const dlBtn = document.createElement("button");
      dlBtn.type = "button";
      dlBtn.className = "btn btn-secondary btn-sm";
      dlBtn.textContent = "Tải xuống";
      dlBtn.addEventListener("click", () => handleDownloadFile(item));
      actions.appendChild(dlBtn);

      if (isEditableTextFile(item.name)) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-secondary btn-sm";
        editBtn.textContent = "Sửa nội dung";
        editBtn.addEventListener("click", () => handleOpenEditFile(item));
        actions.appendChild(editBtn);
      }

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Xóa";
      delBtn.addEventListener("click", () => handleDeleteFile(item));
      actions.appendChild(delBtn);
    }

    li.appendChild(mainRow);
    li.appendChild(actions);
    els.fileList.appendChild(li);
  }
}

function appendScanLog(line) {
  const now = new Date().toLocaleTimeString("vi-VN", { hour12: false });
  const current = els.uploadScanLog.textContent;
  els.uploadScanLog.textContent = current === "[Sẵn sàng] Chọn file để quét kiểm tra dấu hiệu mã độc trước khi tải lên."
    ? `[${now}] ${line}`
    : `${current}\n[${now}] ${line}`;
  els.uploadScanLog.scrollTop = els.uploadScanLog.scrollHeight;
}

function resetUploadModal() {
  state.uploadQueue = [];
  els.fileInput.value = "";
  els.uploadSelectedSummary.textContent = "Chưa chọn file nào";
  els.uploadScanTableBody.innerHTML = '<tr><td colspan="4" class="scan-empty-cell">Chưa có file được chọn.</td></tr>';
  els.btnConfirmUploadScan.disabled = true;
}

function renderUploadScanTable() {
  if (!state.uploadQueue.length) {
    els.uploadSelectedSummary.textContent = "Chưa chọn file nào";
    els.uploadScanTableBody.innerHTML = '<tr><td colspan="4" class="scan-empty-cell">Chưa có file được chọn.</td></tr>';
    els.btnConfirmUploadScan.disabled = true;
    return;
  }

  els.uploadSelectedSummary.textContent = `Đã chọn ${state.uploadQueue.length} file`;
  els.uploadScanTableBody.innerHTML = "";

  state.uploadQueue.forEach((entry, idx) => {
    const tr = document.createElement("tr");

    const tdName = document.createElement("td");
    tdName.textContent = entry.file.name;

    const tdSize = document.createElement("td");
    tdSize.textContent = formatFileSize(entry.file.size);

    const tdStatus = document.createElement("td");
    const badge = document.createElement("span");
    if (entry.status === "danger") {
      badge.className = "scan-badge scan-danger";
      badge.textContent = "Nghi mã độc";
    } else if (entry.status === "warn") {
      badge.className = "scan-badge scan-warn";
      badge.textContent = "Cảnh báo";
    } else if (entry.status === "safe") {
      badge.className = "scan-badge scan-safe";
      badge.textContent = "An toàn";
    } else {
      badge.className = "scan-badge";
      badge.textContent = "Đang quét...";
    }
    tdStatus.appendChild(badge);

    const tdAct = document.createElement("td");
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger btn-sm";
    delBtn.textContent = "Bỏ";
    delBtn.addEventListener("click", () => {
      state.uploadQueue.splice(idx, 1);
      appendScanLog(`Đã bỏ file "${entry.file.name}" khỏi danh sách.`);
      renderUploadScanTable();
    });
    tdAct.appendChild(delBtn);

    tr.appendChild(tdName);
    tr.appendChild(tdSize);
    tr.appendChild(tdStatus);
    tr.appendChild(tdAct);
    els.uploadScanTableBody.appendChild(tr);
  });

  const hasScanning = state.uploadQueue.some((e) => e.status === "scanning");
  els.btnConfirmUploadScan.disabled = hasScanning || state.uploadQueue.length === 0;
}

async function scanFileForMalware(file) {
  const findings = [];
  let level = "safe";
  const ext = getExtension(file.name);
  const dangerousExts = new Set(["exe", "bat", "cmd", "com", "scr", "pif", "vbs", "vbe", "js", "jse", "wsf", "wsh", "ps1", "hta", "msi", "apk", "jar"]);

  appendScanLog(`Bắt đầu quét "${file.name}" (${formatFileSize(file.size)})...`);

  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);

  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    level = "danger";
    findings.push("Phát hiện chữ ký thực thi PE/MZ (.exe/.dll)");
  }
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
    level = "danger";
    findings.push("Phát hiện tệp nhị phân ELF");
  }
  if (dangerousExts.has(ext) && level === "safe") {
    level = "warn";
    findings.push(`Phần mở rộng ".${ext}" cần lưu ý khi thực thi`);
  }

  const sampleText = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.length, 262144)));
  const highRiskPatterns = [
    { re: /eval\s*\(\s*(atob|unescape|fromCharCode)/i, msg: "Mẫu giải mã/thực thi chuỗi ẩn (eval/atob/fromCharCode)" },
    { re: /powershell(\.exe)?\s+.*(-enc|-encodedcommand|downloadstring|invoke-expression|iex)/i, msg: "Lệnh PowerShell tải/thực thi mã từ xa" },
    { re: /cmd(\.exe)?\s+\/c\s+/i, msg: "Lệnh thực thi shell cmd /c" },
    { re: /wscript\.shell|activexobject\s*\(\s*["']wscript/i, msg: "Gọi đối tượng thực thi hệ thống WScript.Shell" }
  ];

  for (const rule of highRiskPatterns) {
    if (rule.re.test(sampleText)) {
      level = "danger";
      findings.push(rule.msg);
    }
  }

  if (findings.length === 0) {
    appendScanLog(`[AN TOÀN] "${file.name}" không phát hiện dấu hiệu mã độc phổ biến.`);
  } else if (level === "danger") {
    appendScanLog(`[NGHI MÃ ĐỘC] "${file.name}": ${findings.join("; ")}.`);
  } else {
    appendScanLog(`[CẢNH BÁO] "${file.name}": ${findings.join("; ")}.`);
  }

  return { status: level, findings };
}

async function handleStageUploadFiles(fileList) {
  if (!fileList || fileList.length === 0) return;
  const newEntries = Array.from(fileList).map((file) => ({
    file,
    status: "scanning",
    findings: []
  }));
  state.uploadQueue = [...state.uploadQueue, ...newEntries];
  els.fileInput.value = "";
  renderUploadScanTable();

  for (const entry of newEntries) {
    const result = await scanFileForMalware(entry.file);
    entry.status = result.status;
    entry.findings = result.findings;
    renderUploadScanTable();
  }
}

async function handleUploadFiles(fileList) {
  if (!fileList || fileList.length === 0) return;
  if (!ensureTokenOrPrompt()) return;

  const files = Array.from(fileList);
  for (const file of files) {
    const targetPath = `${state.currentPath}/${file.name}`.replace(/\/+/g, "/");
    setLoading(true, `Đang tải lên ${file.name}...`);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const base64Content = uint8ArrayToBase64(new Uint8Array(arrayBuffer));

      let existingSha = null;
      try {
        const existing = await getFileItem({ path: targetPath, token: state.token });
        if (existing && existing.sha) {
          const confirmed = window.confirm(
            `File "${file.name}" đã tồn tại tại ${targetPath}. Ghi đè bằng SHA hiện tại?`
          );
          if (!confirmed) {
            showToast(`Đã bỏ qua "${file.name}".`, "info");
            continue;
          }
          existingSha = existing.sha;
        }
      } catch {
        // tạo mới
      }

      await putFileContent({
        path: targetPath,
        base64Content,
        message: `CloudFiles: upload ${targetPath}`,
        token: state.token,
        sha: existingSha
      });

      showToast(`Đã tải lên "${file.name}".`, "success");
    } catch (err) {
      showToast(`Lỗi upload "${file.name}": ${err.message}`, "error");
    }
  }

  els.fileInput.value = "";
  await loadCurrentDirectory();
}

async function handleCreateFolder(folderName) {
  if (!ensureTokenOrPrompt()) return;
  const cleanName = folderName.trim().replace(/[\/:*?"<>|]/g, "-");
  if (!cleanName) {
    showToast("Tên thư mục không hợp lệ.", "error");
    return;
  }

  const folderPath = `${state.currentPath}/${cleanName}`.replace(/\/+/g, "/");
  setLoading(true, `Đang tạo thư mục ${cleanName}...`);
  try {
    await createGitHubFolder({ folderPath, token: state.token });
    closeModal(els.folderModal);
    els.folderNameInput.value = "";
    showToast(`Đã tạo thư mục "${cleanName}".`, "success");
    await loadCurrentDirectory();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    setLoading(false);
  }
}

function handleOpenNewFile() {
  if (!ensureTokenOrPrompt()) return;
  state.editingFile = null;
  els.editorModalTitle.textContent = "Tạo file văn bản mới";
  els.editorFileNameInput.value = "";
  els.editorFileNameInput.disabled = false;
  els.editorContentTextarea.value = "";
  openModal(els.editorModal);
}

async function handleOpenEditFile(item) {
  if (!ensureTokenOrPrompt()) return;
  setLoading(true, `Đang mở ${item.name}...`);
  try {
    const fileData = await getFileItem({ path: item.path, token: state.token });
    state.editingFile = { path: item.path, name: item.name, sha: fileData.sha };
    els.editorModalTitle.textContent = `Sửa nội dung: ${item.name}`;
    els.editorFileNameInput.value = item.name;
    els.editorFileNameInput.disabled = true;
    els.editorContentTextarea.value = base64ToUtf8String(fileData.content || "");
    openModal(els.editorModal);
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    setLoading(false);
  }
}

async function handleSaveEditor(e) {
  e.preventDefault();
  if (!ensureTokenOrPrompt()) return;

  const base64Content = utf8StringToBase64(els.editorContentTextarea.value);
  let targetPath = "";
  let sha = null;
  let commitMsg = "";

  if (state.editingFile) {
    targetPath = state.editingFile.path;
    sha = state.editingFile.sha;
    commitMsg = `CloudFiles: edit ${targetPath}`;
  } else {
    const rawName = els.editorFileNameInput.value.trim();
    if (!rawName) {
      showToast("Vui lòng nhập tên file.", "error");
      return;
    }
    targetPath = `${state.currentPath}/${rawName}`.replace(/\/+/g, "/");
    commitMsg = `CloudFiles: create ${targetPath}`;
  }

  setLoading(true, "Đang lưu file lên GitHub...");
  try {
    await putFileContent({
      path: targetPath,
      base64Content,
      message: commitMsg,
      token: state.token,
      sha
    });
    closeModal(els.editorModal);
    showToast("Đã lưu file lên GitHub.", "success");
    await loadCurrentDirectory();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    setLoading(false);
  }
}

async function deleteFolderRecursive(folderPath, token) {
  const entries = await listContents({ path: folderPath, token });
  for (const entry of entries) {
    if (entry.type === "dir") {
      await deleteFolderRecursive(entry.path, token);
    } else if (entry.sha) {
      await deleteFileItem({ path: entry.path, sha: entry.sha, token });
    }
  }
}

async function handleDeleteFolder(item) {
  if (!ensureTokenOrPrompt()) return;
  if (!window.confirm(`Xóa thư mục "${item.name}" và toàn bộ nội dung bên trong?`)) return;

  setLoading(true, `Đang xóa thư mục ${item.name}...`);
  try {
    await deleteFolderRecursive(item.path, state.token);
    showToast(`Đã xóa thư mục "${item.name}".`, "success");
    await loadCurrentDirectory();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    setLoading(false);
  }
}

async function handleDeleteFile(item) {
  if (!ensureTokenOrPrompt()) return;
  if (!window.confirm(`Xóa file "${item.name}" khỏi GitHub?`)) return;

  setLoading(true, `Đang xóa ${item.name}...`);
  try {
    const latest = await getFileItem({ path: item.path, token: state.token });
    await deleteFileItem({
      path: item.path,
      sha: latest.sha,
      token: state.token
    });
    showToast(`Đã xóa "${item.name}".`, "success");
    await loadCurrentDirectory();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    setLoading(false);
  }
}

async function fetchFileBlobUrl(item) {
  const fileData = await getFileItem({ path: item.path, token: state.token });
  const bytes = base64ToUint8Array(fileData.content || "");
  const ext = getExtension(item.name);
  let mime = "application/octet-stream";
  if (ext === "png") mime = "image/png";
  else if (ext === "jpg" || ext === "jpeg") mime = "image/jpeg";
  else if (ext === "gif") mime = "image/gif";
  else if (ext === "svg") mime = "image/svg+xml";
  else if (ext === "pdf") mime = "application/pdf";
  else if (isEditableTextFile(item.name)) mime = "text/plain;charset=utf-8";

  const blob = new Blob([bytes], { type: mime });
  return { url: URL.createObjectURL(blob), bytes };
}

async function handleDownloadFile(item) {
  setLoading(true, `Đang tải ${item.name}...`);
  try {
    const { url } = await fetchFileBlobUrl(item);
    const a = document.createElement("a");
    a.href = url;
    a.download = item.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Đã tải xuống "${item.name}".`, "success");
  } catch (err) {
    showToast(`Lỗi tải file: ${err.message}`, "error");
  } finally {
    setLoading(false);
  }
}

async function handlePreviewFile(item) {
  const ext = getExtension(item.name);
  setLoading(true, `Đang xem trước ${item.name}...`);
  try {
    const { url, bytes } = await fetchFileBlobUrl(item);
    els.previewModalTitle.textContent = item.name;
    els.btnPreviewDownload.href = url;
    els.btnPreviewDownload.download = item.name;
    els.previewBody.innerHTML = "";

    if (IMAGE_EXTENSIONS.has(ext)) {
      const img = document.createElement("img");
      img.src = url;
      img.alt = item.name;
      els.previewBody.appendChild(img);
    } else if (ext === "pdf") {
      const iframe = document.createElement("iframe");
      iframe.src = url;
      els.previewBody.appendChild(iframe);
    } else if (isEditableTextFile(item.name)) {
      const pre = document.createElement("pre");
      pre.className = "preview-text";
      pre.textContent = new TextDecoder("utf-8").decode(bytes);
      els.previewBody.appendChild(pre);
    } else {
      const p = document.createElement("p");
      p.className = "modal-desc";
      p.textContent = `File nhị phân (${formatFileSize(item.size)}). Nhấn "Tải xuống" để lưu về thiết bị.`;
      els.previewBody.appendChild(p);
    }

    openModal(els.previewModal);
  } catch (err) {
    showToast(`Không thể xem file: ${err.message}`, "error");
  } finally {
    setLoading(false);
  }
}

function bindEvents() {
  els.btnBack.addEventListener("click", navigateBack);
  els.btnRefresh.addEventListener("click", () => loadCurrentDirectory());

  els.btnMenu.addEventListener("click", openDrawer);
  els.btnCloseDrawer.addEventListener("click", closeDrawer);
  els.drawerBackdrop.addEventListener("click", closeDrawer);

  els.navRootDir.addEventListener("click", () => {
    closeDrawer();
    navigateTo(REPO_CONFIG.rootPath);
  });

  els.navPickTokenFile.addEventListener("click", () => {
    closeDrawer();
    triggerTokenFilePicker();
  });

  els.navDownloadTokenZip.addEventListener("click", async () => {
    closeDrawer();
    await handleDownloadTokenFromWebsite();
  });

  els.navClearToken.addEventListener("click", () => {
    closeDrawer();
    state.token = "";
    state.tokenLabel = "";
    clearTokenFromStorage();
    updateStatusBadges();
    showToast("Đã xóa token đã lưu. Vui lòng nạp lại khi cần.", "info");
  });

  els.navRefreshList.addEventListener("click", async () => {
    closeDrawer();
    await loadCurrentDirectory();
  });

  els.btnLoadTokenQuick.addEventListener("click", triggerTokenFilePicker);
  els.btnSelectTokenFromBanner.addEventListener("click", triggerTokenFilePicker);
  els.btnDownloadTokenZipQuick.addEventListener("click", handleDownloadTokenFromWebsite);
  els.btnDownloadZipFromBanner.addEventListener("click", handleDownloadTokenFromWebsite);

  els.tokenFileInput.addEventListener("change", (e) => {
    handleTokenFileSelected(e.target.files?.[0]);
  });

  els.unlockZipForm.addEventListener("submit", handleUnlockZipSubmit);

  document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-toggle-pw");
      const input = document.getElementById(targetId);
      if (!input) return;
      const isHidden = input.type === "password";
      input.type = isHidden ? "text" : "password";
      btn.textContent = isHidden ? "Ẩn" : "Hiện";
    });
  });

  els.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    els.btnClearSearch.classList.toggle("hidden", !state.searchQuery);
    renderFileList();
  });

  els.btnClearSearch.addEventListener("click", () => {
    state.searchQuery = "";
    els.searchInput.value = "";
    els.btnClearSearch.classList.add("hidden");
    renderFileList();
  });

  els.btnUploadTrigger.addEventListener("click", () => {
    if (!ensureTokenOrPrompt()) return;
    resetUploadModal();
    openModal(els.uploadModal);
  });

  els.btnPickUploadFiles.addEventListener("click", () => {
    els.fileInput.click();
  });

  els.btnClearScanLog.addEventListener("click", () => {
    els.uploadScanLog.textContent = "[Đã xóa log]";
  });

  els.uploadModalForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.uploadQueue.length) return;
    const dangerItems = state.uploadQueue.filter((item) => item.status === "danger");
    if (dangerItems.length > 0) {
      const ok = window.confirm(
        `Có ${dangerItems.length} file có dấu hiệu nghi mã độc. Vẫn muốn tải lên GitHub?`
      );
      if (!ok) {
        appendScanLog("Đã hủy tải lên do có file nghi mã độc.");
        return;
      }
    }
    const filesToUpload = state.uploadQueue.map((item) => item.file);
    closeModal(els.uploadModal);
    resetUploadModal();
    await handleUploadFiles(filesToUpload);
  });

  els.fileInput.addEventListener("change", (e) => {
    handleStageUploadFiles(e.target.files);
  });

  els.btnNewFolderTrigger.addEventListener("click", () => {
    if (!ensureTokenOrPrompt()) return;
    els.folderNameInput.value = "";
    openModal(els.folderModal);
  });

  els.folderForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    await handleCreateFolder(els.folderNameInput.value);
  });

  els.btnNewFileTrigger.addEventListener("click", handleOpenNewFile);
  els.editorForm.addEventListener("submit", handleSaveEditor);

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-close-modal");
      const modal = document.getElementById(id);
      if (modal) {
        if (id === "unlockZipModal") state.pendingZip = null;
        closeModal(modal);
      }
    });
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        if (backdrop.id === "unlockZipModal") state.pendingZip = null;
        closeModal(backdrop);
      }
    });
  });
}

async function bootstrap() {
  mountWhales();
  bindEvents();
  updateStatusBadges();
  renderBreadcrumb();
  await loadCurrentDirectory();
}

bootstrap();
