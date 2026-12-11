// GitHub REST API wrapper cho CloudFiles
const GITHUB_API_BASE = "https://api.github.com";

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
    // ignore JSON parse error
  }
  return new Error(`${fallbackMsg} [HTTP ${response.status}]${detail}`);
}

/**
 * Chuyển Uint8Array sang chuỗi Base64 an toàn cho dữ liệu nhị phân lớn.
 */
export function uint8ArrayToBase64(uint8) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < uint8.length; i += chunkSize) {
    const chunk = uint8.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

/**
 * Chuyển chuỗi Base64 từ GitHub Contents API về Uint8Array.
 */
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

/**
 * GET Contents API: liệt kê file & thư mục tại đường dẫn chỉ định.
 */
export async function listContents({ owner, repo, branch, path, token }) {
  const encodedPath = encodeRepoPath(path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;

  const res = await fetch(url, {
    method: "GET",
    headers: buildHeaders(token)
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

/**
 * GET Contents API cho một file đơn lẻ (lấy sha và content base64).
 */
export async function getFileItem({ owner, repo, branch, path, token }) {
  const encodedPath = encodeRepoPath(path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;

  const res = await fetch(url, {
    method: "GET",
    headers: buildHeaders(token)
  });

  if (!res.ok) {
    throw await parseGitHubError(res, "Không thể đọc thông tin file trên GitHub");
  }

  return res.json();
}

/**
 * PUT Contents API: tạo mới hoặc cập nhật file (bắt buộc truyền sha nếu file đã tồn tại để tránh ghi đè ngoài ý muốn).
 */
export async function putFileContent({ owner, repo, branch, path, base64Content, message, token, sha = null }) {
  if (!token) {
    throw new Error("Chưa có GitHub Token đã giải mã. Vui lòng mở khóa Két Token trước.");
  }

  const encodedPath = encodeRepoPath(path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;

  const body = {
    message: message || `CloudFiles: update ${path}`,
    content: base64Content,
    branch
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

/**
 * Tạo thư mục trên GitHub bằng cách tạo file .gitkeep bên trong.
 */
export async function createGitHubFolder({ owner, repo, branch, folderPath, token }) {
  const cleanFolder = String(folderPath || "").replace(/^\/+|\/+$/g, "");
  const gitkeepPath = `${cleanFolder}/.gitkeep`;
  const emptyBase64 = utf8StringToBase64("");
  return putFileContent({
    owner,
    repo,
    branch,
    path: gitkeepPath,
    base64Content: emptyBase64,
    message: `CloudFiles: create folder ${cleanFolder}`,
    token,
    sha: null
  });
}

/**
 * DELETE Contents API: xóa file bằng path và sha hiện tại.
 */
export async function deleteFileItem({ owner, repo, branch, path, sha, token }) {
  if (!token) {
    throw new Error("Chưa có GitHub Token đã giải mã. Vui lòng mở khóa Két Token trước.");
  }
  if (!sha) {
    throw new Error("Thiếu SHA của file cần xóa.");
  }

  const encodedPath = encodeRepoPath(path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;

  const res = await fetch(url, {
    method: "DELETE",
    headers: {
      ...buildHeaders(token),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      message: `CloudFiles: delete ${path}`,
      sha,
      branch
    })
  });

  if (!res.ok) {
    throw await parseGitHubError(res, `Không thể xóa file ${path}`);
  }

  return res.json();
}
