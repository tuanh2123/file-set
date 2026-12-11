// Firebase SDK v11.10.0 via CDN (Modular ESM)
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getDatabase, ref, get } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

export const FIREBASE_CONFIG = {
  apiKey: "",
  authDomain: "cloud-file-49f35.firebaseapp.com",
  databaseURL: "https://cloud-file-49f35-default-rtdb.firebaseio.com",
  projectId: "cloud-file-49f35",
  storageBucket: "cloud-file-49f35.firebasestorage.app",
  messagingSenderId: "1057009789757",
  appId: "1:1057009789757:web:b27dbcead33a6c4cba7354",
  measurementId: "G-8LEECLLM2W"
};

export const DEFAULT_GITHUB_CONFIG = {
  owner: "tuanh2123",
  repo: "file-set",
  branch: "main",
  path: "file"
};

let appInstance = null;
let dbInstance = null;

function getDbInstance() {
  if (!appInstance) {
    appInstance = initializeApp(FIREBASE_CONFIG);
  }
  if (!dbInstance) {
    dbInstance = getDatabase(appInstance, FIREBASE_CONFIG.databaseURL);
  }
  return dbInstance;
}

/**
 * Đọc node /github-token từ Firebase Realtime Database.
 * Hỗ trợ cả trường hợp dữ liệu lưu trực tiếp hoặc lồng trong { ciphertext, salt, iv, ... }.
 */
export async function fetchGitHubTokenConfig() {
  const db = getDbInstance();
  const tokenRef = ref(db, "/github-token");
  const snapshot = await get(tokenRef);

  if (!snapshot.exists()) {
    throw new Error("Node /github-token không tồn tại hoặc chưa có dữ liệu trên Firebase Realtime Database.");
  }

  const rawVal = snapshot.val();
  if (!rawVal || typeof rawVal !== "object") {
    throw new Error("Dữ liệu tại /github-token không hợp lệ.");
  }

  return {
    owner: String(rawVal.owner || DEFAULT_GITHUB_CONFIG.owner).trim(),
    repo: String(rawVal.repo || DEFAULT_GITHUB_CONFIG.repo).trim(),
    branch: String(rawVal.branch || DEFAULT_GITHUB_CONFIG.branch).trim(),
    path: normalizeRootPath(rawVal.path || DEFAULT_GITHUB_CONFIG.path),
    token: rawVal.token && typeof rawVal.token === "object" ? rawVal.token : rawVal
  };
}

export function normalizeRootPath(p) {
  const cleaned = String(p || "file").replace(/^\/+|\/+$/g, "");
  return cleaned || "file";
}
