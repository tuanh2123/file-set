// GitHub REST API wrapper cho CloudFiles
const GITHUB_API_BASE = "https://api.github.com";

export const REPO_CONFIG = {
  owner: "tuanh2123",
  repo: "file-set",
  branch: "main",
  rootPath: "file"
};

export function normalizeRepoPath(p) {
  const cleaned = String(p || REPO_CONFIG.rootPath).replace(/^\/+|\/+$/g, "");
  return cleaned || REPO_CONFIG.rootPath;
}

function encodeRepoPath(repoPath) {
  return String(repoPath || "")
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function buildHeaders(token) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseGitHubError(response, fallbackMsg) {
  let detail = "";
  try {
    const data = await response.json();
    detail = data?.message ? ` (${data.message})` : "";
  } catch {
    // ignore
  }
  return new Error(`${fallbackMsg} [HTTP ${response.status}]${detail}`);
}

export function uint8ArrayToBase64(uint8) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < uint8.length; i += chunkSize) {
    const chunk = uint8.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64Content) {
  const clean = String(base64Content || "").replace(/\n/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function utf8StringToBase64(text) {
  const enc = new TextEncoder();
  return uint8ArrayToBase64(enc.encode(text));
}

export function base64ToUtf8String(base64Content) {
  const dec = new TextDecoder("utf-8", { fatal: false });
  return dec.decode(base64ToUint8Array(base64Content));
}

export async function listContents({ path, token }) {
  const encodedPath = encodeRepoPath(path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(REPO_CONFIG.owner)}/${encodeURIComponent(REPO_CONFIG.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(REPO_CONFIG.branch)}`;

  const res = await fetch(url, {
    method: "GET",
    headers: buildHeaders(token),
    cache: "no-store"
  });

  if (res.status === 404) {
    return [];
  }

  if (!res.ok) {
    throw await parseGitHubError(res, "Không thể lấy danh sách file từ GitHub");
  }

  const data = await res.json();
  return Array.isArray(data) ? data : [data];
}

export async function getFileItem({ path, token }) {
  const encodedPath = encodeRepoPath(path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(REPO_CONFIG.owner)}/${encodeURIComponent(REPO_CONFIG.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(REPO_CONFIG.branch)}`;

  const res = await fetch(url, {
    method: "GET",
    headers: buildHeaders(token),
    cache: "no-store"
  });

  if (!res.ok) {
    throw await parseGitHubError(res, "Không thể đọc thông tin file trên GitHub");
  }

  return res.json();
}

export async function putFileContent({ path, base64Content, message, token, sha = null }) {
  if (!token) {
    throw new Error("Chưa nạp GitHub Token từ tệp .txt.");
  }

  const encodedPath = encodeRepoPath(path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(REPO_CONFIG.owner)}/${encodeURIComponent(REPO_CONFIG.repo)}/contents/${encodedPath}`;

  const body = {
    message: message || `CloudFiles: update ${path}`,
    content: base64Content,
    branch: REPO_CONFIG.branch
  };

  if (sha) {
    body.sha = sha;
  }

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      ...buildHeaders(token),
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    throw await parseGitHubError(res, `Không thể lưu file ${path}`);
  }

  return res.json();
}

export async function createGitHubFolder({ folderPath, token }) {
  const cleanFolder = String(folderPath || "").replace(/^\/+|\/+$/g, "");
  const gitkeepPath = `${cleanFolder}/.gitkeep`;
  return putFileContent({
    path: gitkeepPath,
    base64Content: utf8StringToBase64(""),
    message: `CloudFiles: create folder ${cleanFolder}`,
    token,
    sha: null
  });
}

export async function deleteFileItem({ path, sha, token }) {
  if (!token) {
    throw new Error("Chưa nạp GitHub Token từ tệp .txt.");
  }
  if (!sha) {
    throw new Error("Thiếu SHA của file cần xóa.");
  }

  const encodedPath = encodeRepoPath(path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(REPO_CONFIG.owner)}/${encodeURIComponent(REPO_CONFIG.repo)}/contents/${encodedPath}`;

  const res = await fetch(url, {
    method: "DELETE",
    headers: {
      ...buildHeaders(token),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      message: `CloudFiles: delete ${path}`,
      sha,
      branch: REPO_CONFIG.branch
    })
  });

  if (!res.ok) {
    throw await parseGitHubError(res, `Không thể xóa file ${path}`);
  }

  return res.json();
}
