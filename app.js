import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getDatabase, ref, get, set, remove } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getDatabase(app);
const $=id=>document.getElementById(id);
const S={user:null,mode:"login",repos:[],active:null,path:"",token:null,vaultPassword:null,current:null,files:[]};
const API="https://api.github.com";
const ROOT_DIR="file"; // Giá trị path trong Firebase là file/; thao tác GitHub dùng đường dẫn chuẩn file.
function toast(s){const t=$("toast");t.textContent=s;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2800)}
function msg(id,s){$(id).textContent=s}
function ghHeaders(){return {Accept:"application/vnd.github+json",Authorization:`Bearer ${S.token}`,"X-GitHub-Api-Version":"2022-11-28"}}
async function gh(url,opts={}){const r=await fetch(url,{...opts,headers:{...ghHeaders(),...(opts.headers||{})}});let d={};try{d=await r.json()}catch{}if(!r.ok)throw Error(d.message||`GitHub API ${r.status}`);return d}
const repoRoot=()=>`https://api.github.com/repos/${encodeURIComponent(S.active.owner)}/${encodeURIComponent(S.active.repo)}/contents`;
function fileUrl(path=""){return `${repoRoot()}/${path.split("/").filter(Boolean).map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(S.active.branch)}`}
function b64bytes(bytes){let bin="";for(let i=0;i<bytes.length;i+=0x8000)bin+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(bin)}
function unb64(s){const bin=atob(s);return Uint8Array.from(bin,c=>c.charCodeAt(0))}
async function deriveKey(password,salt){const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:250000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"])}
async function encryptToken(token,password){const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await deriveKey(password,salt),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(token));return {v:1,alg:"AES-GCM",salt:b64bytes(salt),iv:b64bytes(iv),cipher:b64bytes(new Uint8Array(cipher))}}
async function decryptToken(data,password){const key=await deriveKey(password,unb64(data.salt));const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(data.iv)},key,unb64(data.cipher));return new TextDecoder().decode(plain)}
function setMode(mode){S.mode=mode;$("loginTab").classList.toggle("active",mode==="login");$("registerTab").classList.toggle("active",mode==="register");$("authSubmit").textContent=mode==="login"?"Đăng nhập":"Tạo tài khoản";$("password").autocomplete=mode==="login"?"current-password":"new-password";msg("authMsg","")}
$("loginTab").onclick=()=>setMode("login");$("registerTab").onclick=()=>setMode("register");
$("authSubmit").onclick=async()=>{try{const email=$("email").value.trim(),password=$("password").value;if(!email||!password)throw Error("Nhập email và mật khẩu.");if(S.mode==="register")await createUserWithEmailAndPassword(auth,email,password);else await signInWithEmailAndPassword(auth,email,password)}catch(e){msg("authMsg",friendly(e))}};
function friendly(e){return e.code==="auth/email-already-in-use"?"Email đã được đăng ký.":e.code==="auth/weak-password"?"Mật khẩu cần ít nhất 6 ký tự.":e.code==="auth/invalid-credential"?"Email hoặc mật khẩu không đúng.":e.message}
onAuthStateChanged(auth,async user=>{S.user=user;S.token=null;S.vaultPassword=null;$("authPanel").hidden=!!user;$("appPanel").hidden=!user;$("logout").hidden=!user;$("who").textContent=user?user.email:"Chưa đăng nhập";if(user)await loadRepos()});
$("logout").onclick=()=>signOut(auth);
async function loadRepos(){try{
 const base=`users/${S.user.uid}`;
 const snap=await get(ref(db,`${base}/github-token`));
 let config=snap.exists()?snap.val():null;
 // Tương thích dữ liệu cũ: tự chuyển kết nối githubConnections sang cấu trúc github-token.
 if(!config){const old=await get(ref(db,`${base}/githubConnections`));if(old.exists()){const first=Object.values(old.val())[0];if(first){config={owner:first.owner,repo:first.repo,branch:first.branch||"main",path:"file/",token:first.encryptedToken,createdAt:first.createdAt||Date.now()};await set(ref(db,`${base}/github-token`),config)}}}
 S.repos=config?[{id:"default",...config}]:[];renderRepoSelect();$("repoCount").textContent=S.repos.length;
 if(S.repos.length){S.active=S.repos[0];$("repoSelect").value=S.active.id;S.path=(S.active.path||"file/").replace(/^\/+|\/+$/g,"")||ROOT_DIR;await askVault()}else{S.active=null;S.token=null;renderFiles()}
 }catch(e){toast("Không đọc được Firebase: "+e.message)}}
function renderRepoSelect(){$("repoSelect").innerHTML=S.repos.map(r=>`<option value="${esc(r.id)}">${esc(r.owner)}/${esc(r.repo)} (${esc(r.branch)})</option>`).join("");$("repoCount").textContent=S.repos.length}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function askVault(){if(!S.active)return;S.token=null;S.vaultPassword=null;$("vaultDialog").showModal();$("unlockPassword").value="";msg("vaultMsg","")}
$("repoSelect").onchange=async()=>{S.active=S.repos.find(x=>x.id===$("repoSelect").value);S.path=ROOT_DIR;await askVault()};
$("addRepo").onclick=()=>$("repoDialog").showModal();
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close).close());
function getForm(){const owner=$("ghOwner").value.trim(),repo=$("ghRepo").value.trim(),branch=$("ghBranch").value.trim()||"main",token=$("ghToken").value.trim(),password=$("vaultPassword").value;if(!owner||!repo||!token)throw Error("Nhập đầy đủ GitHub username, repository và token.");if(password.length<8)throw Error("Mật khẩu két phải có ít nhất 8 ký tự.");return {owner,repo,branch,token,password}}
$("testGithub").onclick=async()=>{try{const x=getForm();const r=await fetch(`${API}/repos/${encodeURIComponent(x.owner)}/${encodeURIComponent(x.repo)}`,{headers:{Accept:"application/vnd.github+json",Authorization:`Bearer ${x.token}`}});if(!r.ok)throw Error((await r.json()).message||"Token/repository không hợp lệ");msg("repoMsg","Kết nối GitHub thành công.");}catch(e){msg("repoMsg",e.message)}};
$("saveRepo").onclick=async()=>{try{const x=getForm();const r=await fetch(`${API}/repos/${encodeURIComponent(x.owner)}/${encodeURIComponent(x.repo)}`,{headers:{Accept:"application/vnd.github+json",Authorization:`Bearer ${x.token}`}});if(!r.ok)throw Error((await r.json()).message||"GitHub không chấp nhận token.");const encrypted=await encryptToken(x.token,x.password);const id=crypto.randomUUID();const data={owner:x.owner,repo:x.repo,branch:x.branch,path:"file/",token:encrypted,createdAt:Date.now()};await set(ref(db,`users/${S.user.uid}/github-token`),data);S.repos=[{id:"default",...data}];renderRepoSelect();S.active=S.repos[0];$("repoSelect").value="default";S.token=x.token;S.vaultPassword=x.password;S.path=ROOT_DIR;$("repoDialog").close();$("ghToken").value="";$("vaultPassword").value="";await loadFiles();toast("Đã mã hóa token và lưu kết nối vào Firebase.")}catch(e){msg("repoMsg",e.message)}};
$("unlock").onclick=async()=>{try{const password=$("unlockPassword").value;if(!password)throw Error("Nhập mật khẩu két.");S.token=await decryptToken(S.active.token,password);S.vaultPassword=password;await gh(`${API}/repos/${encodeURIComponent(S.active.owner)}/${encodeURIComponent(S.active.repo)}`);$("vaultDialog").close();await loadFiles();toast("Đã mở khóa repository.")}catch(e){S.token=null;msg("vaultMsg","Không mở được két. Kiểm tra mật khẩu hoặc quyền token.")}};
async function loadFiles(){if(!S.token||!S.active)return;try{const u=fileUrl(S.path);const data=await gh(u);S.files=Array.isArray(data)?data:[data];$("pathLabel").textContent="/"+S.path;$("branchName").textContent=S.active.branch;renderFiles()}catch(e){if(e.message.includes("Not Found")){S.files=[];if(S.path===ROOT_DIR){try{await put(ROOT_DIR+"/.gitkeep",new Uint8Array(),null,"Create file/ storage folder");S.files=[];renderFiles();toast("Đã tạo thư mục file/ trên GitHub.")}catch(createError){renderFiles();toast("Không tạo được file/: "+createError.message)}}else renderFiles()}else toast("Lỗi tải repository: "+e.message)}}
function renderFiles(){const q=$("search").value.toLowerCase(),list=S.files.filter(f=>f.name.toLowerCase().includes(q));$("fileCount").textContent=list.length; if(!S.active){$("fileGrid").innerHTML='<div class="empty">Chưa có repository. Hãy kết nối GitHub để bắt đầu.</div>';return}if(!S.token){$("fileGrid").innerHTML='<div class="empty">Repository đã khóa. Mở khóa để xem tệp.</div>';return}if(!list.length){$("fileGrid").innerHTML='<div class="empty">Thư mục trống hoặc không có kết quả.</div>';return}
$("fileGrid").innerHTML=list.map((f,i)=>{const dir=f.type==="dir",ext=f.name.split(".").pop().toLowerCase(),icons={html:"🌐",htm:"🌐",txt:"▤",md:"▤",css:"🎨",js:"⚙",json:"{}",png:"▧",jpg:"▧",jpeg:"▧",pdf:"▣",zip:"▦"};return `<article class="item"><div class="fileicon">${dir?"📁":icons[ext]||"▧"}</div><div class="filename" title="${esc(f.name)}">${esc(f.name)}</div><div class="meta">${dir?"Thư mục":size(f.size)}</div><div class="itemActions">${dir?`<button class="mini" data-open="${i}">Mở</button>`:`<button class="mini" data-edit="${i}">Sửa</button><button class="mini" data-down="${i}">Tải</button>`}<button class="mini" data-delete="${i}">Xóa</button></div></article>`}).join("");
$("fileGrid").querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>{S.path=[S.path,list[+b.dataset.open].name].filter(Boolean).join("/");loadFiles()});
$("fileGrid").querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>edit(list[+b.dataset.edit]));
$("fileGrid").querySelectorAll("[data-down]").forEach(b=>b.onclick=()=>download(list[+b.dataset.down]));
$("fileGrid").querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>deleteFile(list[+b.dataset.delete]));
}
function size(n=0){return n<1024?n+" B":n<1048576?(n/1024).toFixed(1)+" KB":(n/1048576).toFixed(1)+" MB"}
async function getContent(f){return gh(fileUrl(f.path))}
function decodeContent(d){return new TextDecoder().decode(unb64(d.content.replace(/\n/g,"")))}
async function edit(f){try{const d=await getContent(f);S.current={...f,sha:d.sha};$("editorName").textContent=f.name;$("editorText").value=decodeContent(d);$("editorDialog").showModal()}catch(e){toast(e.message)}}
function download(f){getContent(f).then(d=>{const a=document.createElement("a"),u=URL.createObjectURL(new Blob([unb64(d.content.replace(/\n/g,""))]));a.href=u;a.download=f.name;a.click();URL.revokeObjectURL(u)}).catch(e=>toast(e.message))}
async function put(path,content,sha,message){const bytes=content instanceof Uint8Array?content:new TextEncoder().encode(String(content));const body={message,content:b64bytes(bytes),branch:S.active.branch};if(sha)body.sha=sha;return gh(`${repoRoot()}/${path.split("/").map(encodeURIComponent).join("/")}`,{method:"PUT",body:JSON.stringify(body)})}
$("saveFile").onclick=async()=>{try{await put(S.current.path,$("editorText").value,S.current.sha,"Update "+S.current.name+" via CloudFiles");$("editorDialog").close();toast("Đã lưu file lên GitHub.");loadFiles()}catch(e){toast("Lưu lỗi: "+e.message)}};
$("downloadFile").onclick=()=>{if(!S.current)return;const a=document.createElement("a"),u=URL.createObjectURL(new Blob([$("editorText").value]));a.href=u;a.download=S.current.name;a.click();URL.revokeObjectURL(u)};
async function deleteFile(f){if(!confirm(`Xóa ${f.name} khỏi GitHub?`))return;try{const d=await getContent(f);await gh(`${repoRoot()}/${f.path.split("/").map(encodeURIComponent).join("/")}`,{method:"DELETE",body:JSON.stringify({message:"Delete "+f.name+" via CloudFiles",sha:d.sha,branch:S.active.branch})});toast("Đã xóa.");loadFiles()}catch(e){toast(e.message)}}
$("uploadBtn").onclick=()=>$("fileInput").click();$("fileInput").onchange=async e=>{for(const f of [...e.target.files]){try{const path=[S.path,f.webkitRelativePath||f.name].filter(Boolean).join("/");await put(path,new Uint8Array(await f.arrayBuffer()),null,"Upload "+f.name+" via CloudFiles")}catch(err){toast(`${f.name}: ${err.message}`);return}}e.target.value="";toast("Upload hoàn tất.");loadFiles()};
$("newFolder").onclick=async()=>{const name=prompt("Tên thư mục mới:");if(!name)return;try{await put([S.path,name,".gitkeep"].filter(Boolean).join("/"),"","", "Create folder "+name);toast("Đã tạo thư mục.");loadFiles()}catch(e){toast(e.message)}};
$("refresh").onclick=loadFiles;$("search").oninput=renderFiles;$("upFolder").onclick=()=>{if(S.path!==ROOT_DIR){const parent=S.path.split("/").slice(0,-1).join("/");S.path=parent.length<ROOT_DIR.length?ROOT_DIR:parent;loadFiles()}};
