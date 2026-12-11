// Tạo dáng cá voi xanh thật (Blue Whale) với đường nét mượt mà, vây thật, rãnh bụng và tia nước
export function createRealisticWhaleSVG({ width = 156, height = 74, variant = "swim" } = {}) {
  const ns = "http://www.w3.org/2000/svg";
  const uid = `whale_${variant}_${Math.random().toString(36).slice(2, 8)}`;

  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 220 100");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("realistic-whale-svg");

  svg.innerHTML = `
    <defs>
      <linearGradient id="${uid}_back" x1="20" y1="22" x2="205" y2="66" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#0369a1" />
        <stop offset="48%" stop-color="#0284c7" />
        <stop offset="100%" stop-color="#0ea5e9" />
      </linearGradient>
      <linearGradient id="${uid}_belly" x1="75" y1="54" x2="195" y2="66" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#bae6fd" stop-opacity="0.7" />
        <stop offset="60%" stop-color="#e0f2fe" stop-opacity="0.92" />
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0.96" />
      </linearGradient>
    </defs>

    <!-- Tia nước phun mảnh tự nhiên từ lỗ thở -->
    <g class="whale-spout">
      <path d="M148 24C145 15 138 10 129 8" stroke="#e0f2fe" stroke-width="2.2" stroke-linecap="round" opacity="0.9" />
      <path d="M149 24C150 14 156 8 164 6" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" opacity="0.95" />
      <path d="M148.5 24C148.5 15 148.5 10 148.5 5" stroke="#bae6fd" stroke-width="1.8" stroke-linecap="round" opacity="0.82" />
      <circle cx="127" cy="7" r="1.5" fill="#ffffff" opacity="0.85" />
      <circle cx="166" cy="5.2" r="1.5" fill="#ffffff" opacity="0.85" />
    </g>

    <!-- Vây đuôi cá voi thật có khía chữ V rõ dáng -->
    <path
      d="M32 50C22 40 12 31 5 31C9 38 14 45 20 51C13 57 8 64 5 71C13 71 22 63 32 54Z"
      fill="#0369a1"
      stroke="#082f49"
      stroke-width="1.4"
      stroke-linejoin="round"
    />

    <!-- Thân cá voi xanh thuôn dài, đầu hơi vòm, đuôi thon gọn -->
    <path
      d="M28 52C46 40 82 26 130 25C166 24.2 194 32 206 43C212 48.5 209 55.5 198 59C174 66 128 66.5 82 61.5C56 58.8 39 56.5 28 52Z"
      fill="url(#${uid}_back)"
      stroke="#082f49"
      stroke-width="1.4"
      stroke-linejoin="round"
    />

    <!-- Mảng màu xanh biển đậm/nhạt tự nhiên trên lưng -->
    <path
      d="M64 38C94 30 134 27.5 170 32.5C148 35.5 110 39.5 76 45C67 46.5 61 42 64 38Z"
      fill="#38bdf8"
      opacity="0.38"
    />

    <!-- Vây lưng nhỏ nằm lùi về phía đuôi -->
    <path
      d="M78 35.5C82 30 88 29 92 33.5C88 35 83 36 78 35.5Z"
      fill="#0369a1"
      stroke="#082f49"
      stroke-width="1.1"
      stroke-linejoin="round"
    />

    <!-- Phần bụng sáng và các đường rãnh xếp đặc trưng -->
    <path
      d="M88 61.5C124 64 168 63 198 56.5C178 63.5 136 66.5 90 63.5Z"
      fill="url(#${uid}_belly)"
    />
    <path d="M106 58.5L178 55.5" stroke="#0369a1" stroke-width="1" stroke-linecap="round" opacity="0.5" />
    <path d="M114 60.8L184 57.5" stroke="#0369a1" stroke-width="1" stroke-linecap="round" opacity="0.5" />
    <path d="M124 63L190 59.2" stroke="#0369a1" stroke-width="1" stroke-linecap="round" opacity="0.45" />

    <!-- Vây ngực dài vuốt về phía sau -->
    <path
      d="M148 52C135 64 120 77 112 82C110 83.2 109 80.5 111.5 76C118 67.5 129 56.5 139 49.5Z"
      fill="#075985"
      stroke="#082f49"
      stroke-width="1.2"
      stroke-linejoin="round"
    />

    <!-- Mắt nhỏ đặt đúng vị trí đầu cá voi -->
    <circle cx="186" cy="45.5" r="2.5" fill="#082f49" />
    <circle cx="186.8" cy="44.7" r="0.85" fill="#ffffff" />
  `;

  return svg;
}

export function mountWhales() {
  const slots = document.querySelectorAll("[data-whale-slot]");
  slots.forEach((slot) => {
    const type = slot.getAttribute("data-whale-slot");
    const w = Number(slot.getAttribute("data-whale-w") || 120);
    const h = Number(slot.getAttribute("data-whale-h") || 56);
    slot.innerHTML = "";
    slot.appendChild(createRealisticWhaleSVG({ width: w, height: h, variant: type || "default" }));
  });
}
