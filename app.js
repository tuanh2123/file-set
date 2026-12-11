import {
  DEFAULT_GITHUB_CONFIG,
  fetchGitHubTokenConfig,
  normalizeRootPath
} from "./firebase-config.js";
import {
  decryptTokenWithVaultPassword,
  encryptTokenWithVaultPassword
} from "./crypto.js";
import {
  base64ToUint8Array,
  base64ToUtf8String,
  createGitHubFolder,
  deleteFileItem,
  getFileItem,
  listContents,
  putFileContent,
  uint8ArrayToBase64,
  utf8StringToBase64
} from "./github-api.js";

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "html", "htm", "css", "js", "mjs", "cjs",
  "json", "xml", "svg", "csv", "yml", "yaml", "log", "sh", "py", "ts"
]);

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg"]);

const state = {
  ghConfig: { ...DEFAULT_GITHUB_CONFIG },
  encryptedTokenPayload: null,
  decryptedToken: null,
  firebaseConnected: false,
  currentPath: DEFAULT_GITHUB_CONFIG.path,
  items: [],
  searchQuery: "",
  editingFile: null
};

const els = {
  btnBack: document.getElementById("btnBack"),
  btnRefresh: document.getElementById("btnRefresh"),
  btnMenu: document.getElementById("btnMenu"),
  currentPathLabel: document.getElementById("currentPathLabel"),
  firebaseStatusBadge: document.getElementById("firebaseStatusBadge"),
  githubStatusBadge: document.getElementById("githubStatusBadge"),
  btnVaultQuick: document.getElementById("btnVaultQuick"),
  searchInput: document.getElementById("searchInput"),
  btnClearSearch: document.getElementById("btnClearSearch"),
  btnUploadTrigger: document.getElementById("btnUploadTrigger"),
  btnNewFolderTrigger: document.getElementById("btnNewFolderTrigger"),
  btnNewFileTrigger: document.getElementById("btnNewFileTrigger"),
  fileInput: document.getElementById("fileInput"),
  breadcrumbBar: document.getElementById("breadcrumbBar"),
  vaultPromptBanner: document.getElementById("vaultPromptBanner"),
  btnOpenVaultFromBanner: document.getElementById("btnOpenVaultFromBanner"),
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
  navUnlockVault: document.getElementById("navUnlockVault"),
  navEncryptTool: document.getElementById("navEncryptTool"),
  navRefreshAll: document.getElementById("navRefreshAll"),
  vaultModal: document.getElementById("vaultModal"),
  vaultForm: document.getElementById("vaultForm"),
  remoteConfigPreview: document.getElementById("remoteConfigPreview"),
  vaultPasswordInput: document.getElementById("vaultPasswordInput"),
  vaultError: document.getElementById("vaultError"),
  encryptModal: document.getElementById("encryptModal"),
  encryptForm: document.getElementById("encryptForm"),
  rawTokenInput: document.getElementById("rawTokenInput"),
  newVaultPasswordInput: document.getElementById("newVaultPasswordInput"),
  encryptedOutputBox: document.getElementById("encryptedOutputBox"),
  encryptedOutputPre: document.getElementById("encryptedOutputPre"),
  btnCopyEncrypted: document.getElementById("btnCopyEncrypted"),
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
  if (state.firebaseConnected) {
    els.firebaseStatusBadge.className = "status-pill status-ok";
    els.firebaseStatusBadge.innerHTML = `<span class="status-dot"></span><span>Firebase: Đã kết nối</span>`;
  } else {
    els.firebaseStatusBadge.className = "status-pill status-err";
    els.firebaseStatusBadge.innerHTML = `<span class="status-dot"></span><span>Firebase: Chưa kết nối</span>`;
  }

  if (state.decryptedToken) {
    els.githubStatusBadge.className = "status-pill status-ok";
    els.githubStatusBadge.innerHTML = `<span class="status-dot"></span><span>GitHub: Đã mở khóa</span>`;
    els.vaultPromptBanner.classList.add("hidden");
  } else {
    els.githubStatusBadge.className = "status-pill status-pending";
    els.githubStatusBadge.innerHTML = `<span class="status-dot"></span><span>GitHub: Chưa giải mã</span>`;
    els.vaultPromptBanner.classList.remove("hidden");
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

async function initFirebaseConfig() {
  try {
    const cfg = await fetchGitHubTokenConfig();
    state.ghConfig = {
      owner: cfg.owner,
      repo: cfg.repo,
      branch: cfg.branch,
      path: cfg.path
    };
    state.encryptedTokenPayload = cfg.token;
    state.firebaseConnected = true;

    if (!state.currentPath || state.currentPath === DEFAULT_GITHUB_CONFIG.path) {
      state.currentPath = cfg.path;
    }

    els.remoteConfigPreview.innerHTML = `
      <strong>Cấu hình từ /github-token:</strong><br/>
      Owner: <code>${escapeHtml(cfg.owner)}</code> | Repo: <code>${escapeHtml(cfg.repo)}</code><br/>
      Branch: <code>${escapeHtml(cfg.branch)}</code> | Root Path: <code>${escapeHtml(cfg.path)}/</code>
    `;
    showToast("Đã lấy cấu hình từ Firebase (/github-token).", "success");
  } catch (err) {
    state.firebaseConnected = false;
    els.remoteConfigPreview.textContent = `Không thể đọc /github-token: ${err.message}`;
    showToast(`Firebase: ${err.message}`, "error");
  }
  updateStatusBadges();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderBreadcrumb() {
  const rootPath = normalizeRootPath(state.ghConfig.path);
  const current = normalizeRootPath(state.currentPath);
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
  const normalized = normalizeRootPath(nextPath);
  const rootPath = normalizeRootPath(state.ghConfig.path);
  if (!normalized.startsWith(rootPath)) {
    state.currentPath = rootPath;
  } else {
    state.currentPath = normalized;
  }
  state.searchQuery = "";
  els.searchInput.value = "";
  els.btnClearSearch.classList.add("hidden");
  loadCurrentDirectory();
}

function navigateBack() {
  const rootPath = normalizeRootPath(state.ghConfig.path);
  const current = normalizeRootPath(state.currentPath);
  if (current === rootPath) {
    showToast("Bạn đang ở thư mục gốc của CloudFiles.", "info");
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
      owner: state.ghConfig.owner,
      repo: state.ghConfig.repo,
      branch: state.ghConfig.branch,
      path: state.currentPath,
      token: state.decryptedToken
    });

    // Ẩn .gitkeep khỏi giao diện chính nhưng giữ thông tin thư mục
    const visibleItems = rawItems.filter((item) => item.name !== ".gitkeep");

    // Sắp xếp thư mục trước, file sau theo tên
    visibleItems.sort((a, b) => {
      if (a.type === b.type) return a.name.localeCompare(b.name, "vi");
      return a.type === "dir" ? -1 : 1;
    });

    state.items = visibleItems;
    renderFileList();
  } catch (err) {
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
    sub.textContent = isDir
      ? "Thư mục"
      : `${formatFileSize(item.size)} · ${item.path}`;

    meta.appendChild(title);
    meta.appendChild(sub);
    mainRow.appendChild(icon);
    mainRow.appendChild(meta);

    mainRow.addEventListener("click", () => {
      if (isDir) {
        navigateTo(item.path);
      } else {
        handlePreviewFile(item);
      }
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

function ensureTokenOrPrompt() {
  if (state.decryptedToken) return true;
  els.vaultError.classList.add("hidden");
  els.vaultPasswordInput.value = "";
  openModal(els.vaultModal);
  showToast("Vui lòng nhập mật khẩu két để giải mã GitHub Token.", "info");
  return false;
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

      // Kiểm tra SHA hiện tại để tránh tự ý ghi đè khi chưa có SHA
      let existingSha = null;
      try {
        const existing = await getFileItem({
          owner: state.ghConfig.owner,
          repo: state.ghConfig.repo,
          branch: state.ghConfig.branch,
          path: targetPath,
          token: state.decryptedToken
        });
        if (existing && existing.sha) {
          const confirmed = window.confirm(
            `File "${file.name}" đã tồn tại tại ${targetPath}. Bạn có muốn cập nhật/ghi đè bằng SHA hiện tại không?`
          );
          if (!confirmed) {
            showToast(`Đã bỏ qua file "${file.name}".`, "info");
            continue;
          }
          existingSha = existing.sha;
        }
      } catch {
        // File chưa tồn tại -> tạo mới
      }

      await putFileContent({
        owner: state.ghConfig.owner,
        repo: state.ghConfig.repo,
        branch: state.ghConfig.branch,
        path: targetPath,
        base64Content,
        message: `CloudFiles: upload ${targetPath}`,
        token: state.decryptedToken,
        sha: existingSha
      });

      showToast(`Đã tải lên "${file.name}" thành công.`, "success");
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
    await createGitHubFolder({
      owner: state.ghConfig.owner,
      repo: state.ghConfig.repo,
      branch: state.ghConfig.branch,
      folderPath,
      token: state.decryptedToken
    });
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
  setLoading(true, `Đang mở nội dung ${item.name}...`);
  try {
    const fileData = await getFileItem({
      owner: state.ghConfig.owner,
      repo: state.ghConfig.repo,
      branch: state.ghConfig.branch,
      path: item.path,
      token: state.decryptedToken
    });

    state.editingFile = {
      path: item.path,
      name: item.name,
      sha: fileData.sha
    };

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

  const content = els.editorContentTextarea.value;
  const base64Content = utf8StringToBase64(content);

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
      owner: state.ghConfig.owner,
      repo: state.ghConfig.repo,
      branch: state.ghConfig.branch,
      path: targetPath,
      base64Content,
      message: commitMsg,
      token: state.decryptedToken,
      sha
    });

    closeModal(els.editorModal);
    showToast("Đã lưu file lên GitHub thành công.", "success");
    await loadCurrentDirectory();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    setLoading(false);
  }
}

async function handleDeleteFile(item) {
  if (!ensureTokenOrPrompt()) return;
  const ok = window.confirm(`Bạn có chắc muốn xóa file "${item.name}" khỏi GitHub?`);
  if (!ok) return;

  setLoading(true, `Đang xóa ${item.name}...`);
  try {
    // Lấy SHA mới nhất trước khi xóa
    const latest = await getFileItem({
      owner: state.ghConfig.owner,
      repo: state.ghConfig.repo,
      branch: state.ghConfig.branch,
      path: item.path,
      token: state.decryptedToken
    });

    await deleteFileItem({
      owner: state.ghConfig.owner,
      repo: state.ghConfig.repo,
      branch: state.ghConfig.branch,
      path: item.path,
      sha: latest.sha,
      token: state.decryptedToken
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
  const fileData = await getFileItem({
    owner: state.ghConfig.owner,
    repo: state.ghConfig.repo,
    branch: state.ghConfig.branch,
    path: item.path,
    token: state.decryptedToken
  });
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
    navigateTo(state.ghConfig.path);
  });

  els.navUnlockVault.addEventListener("click", () => {
    closeDrawer();
    els.vaultError.classList.add("hidden");
    els.vaultPasswordInput.value = "";
    openModal(els.vaultModal);
  });

  els.navEncryptTool.addEventListener("click", () => {
    closeDrawer();
    els.encryptedOutputBox.classList.add("hidden");
    openModal(els.encryptModal);
  });

  els.navRefreshAll.addEventListener("click", async () => {
    closeDrawer();
    await initFirebaseConfig();
    await loadCurrentDirectory();
  });

  els.btnVaultQuick.addEventListener("click", () => {
    els.vaultError.classList.add("hidden");
    els.vaultPasswordInput.value = "";
    openModal(els.vaultModal);
  });

  els.btnOpenVaultFromBanner.addEventListener("click", () => {
    els.vaultError.classList.add("hidden");
    els.vaultPasswordInput.value = "";
    openModal(els.vaultModal);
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
    els.fileInput.click();
  });

  els.fileInput.addEventListener("change", (e) => {
    handleUploadFiles(e.target.files);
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

  els.vaultForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    els.vaultError.classList.add("hidden");

    if (!state.encryptedTokenPayload) {
      await initFirebaseConfig();
    }

    try {
      const token = await decryptTokenWithVaultPassword(
        state.encryptedTokenPayload,
        els.vaultPasswordInput.value
      );
      state.decryptedToken = token;
      els.vaultPasswordInput.value = "";
      closeModal(els.vaultModal);
      updateStatusBadges();
      showToast("Đã mở khóa GitHub Token thành công.", "success");
      await loadCurrentDirectory();
    } catch (err) {
      els.vaultError.textContent = err.message;
      els.vaultError.classList.remove("hidden");
    }
  });

  els.encryptForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const encObj = await encryptTokenWithVaultPassword(
        els.rawTokenInput.value.trim(),
        els.newVaultPasswordInput.value
      );
      const firebasePayload = {
        owner: state.ghConfig.owner,
        repo: state.ghConfig.repo,
        branch: state.ghConfig.branch,
        path: state.ghConfig.path,
        token: encObj
      };
      els.encryptedOutputPre.textContent = JSON.stringify(firebasePayload, null, 2);
      els.encryptedOutputBox.classList.remove("hidden");
      showToast("Đã mã hóa token AES-GCM 256-bit.", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  els.btnCopyEncrypted.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(els.encryptedOutputPre.textContent);
      showToast("Đã sao chép JSON vào clipboard.", "success");
    } catch {
      showToast("Không thể sao chép tự động, hãy chọn thủ công.", "info");
    }
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-close-modal");
      const modal = document.getElementById(id);
      if (modal) closeModal(modal);
    });
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        closeModal(backdrop);
      }
    });
  });
}

async function bootstrap() {
  bindEvents();
  updateStatusBadges();
  renderBreadcrumb();
  await initFirebaseConfig();
  await loadCurrentDirectory();
}

bootstrap();
