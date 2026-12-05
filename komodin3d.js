/* KULLEN 3D görüntüleyici
   Model: model/kullen_komodin.glb (Blender'da hazırlandı, doku ürün fotoğrafından).
   Gerekenler: three.js r128 + OrbitControls + GLTFLoader (global THREE).
   Etkileşim: sürükle = döndür, tekerlek/parmak = yakınlaş, çekmeceye tıkla = aç/kapat,
   üst tablaya tıkla ya da butona bas = kart okutulur ve gizli bölme açılır. */
(function () {
  const host = document.getElementById('k3d');
  if (!host || !window.THREE || !THREE.GLTFLoader) return;
  const stage = host.querySelector('.k3d-canvas');
  const status = host.querySelector('#k3d-status');
  const lidBtn = host.querySelector('#k3d-lid');
  const setStatus = s => { if (status) status.textContent = s; };

  // ---- Sahne ----
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 20);
  const HOME_BASE = new THREE.Vector3(1.0, 0.78, 1.3);
  const HOME = { pos: HOME_BASE.clone(), target: new THREE.Vector3(0, 0.3, 0) };
  let userMoved = false;
  camera.position.copy(HOME.pos);

  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.target.copy(HOME.target);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 0.75; controls.maxDistance = 3;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.autoRotate = true; controls.autoRotateSpeed = 0.9;
  controls.update();
  controls.addEventListener('start', () => (userMoved = true));
  // telefonda: yukarı-aşağı kaydırma sayfayı kaydırsın, yana sürükleme komodini çevirsin
  renderer.domElement.style.touchAction = 'pan-y';

  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfc8bd, 0.85));
  const key = new THREE.DirectionalLight(0xffffff, 0.9);
  key.position.set(1.2, 2.2, 1.6); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -1, right: 1, top: 1.4, bottom: -0.6, near: 0.1, far: 6 });
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.012;   // düz renklerde gölge çizgilenmesini önler
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.3); rim.position.set(-1.5, 1, -1); scene.add(rim);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.ShadowMaterial({ opacity: 0.18 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  // ---- Durum ----
  let model = null, lidPivot = null, card = null, ledMat = null;
  const drawers = [];          // {node, closedZ, open, t}
  let lidT = 0, lidTarget = 0, cardAnim = null;
  const bodyMats = [];          // "Mese" malzemesini kullanan meshler
  let oakMap = null, oakNormal = null;
  const handles = [];

  const ease = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) controls.autoRotate = false;

  // ---- Modeli yükle ----
  new THREE.GLTFLoader().load('model/kullen_komodin.glb', gltf => {
    model = gltf.scene;
    model.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        const m = o.material;
        if (m && m.name === 'Mese') { bodyMats.push(o); oakMap = oakMap || m.map; oakNormal = oakNormal || m.normalMap; }
        if (m && m.name === 'LED') { o.material = m.clone(); ledMat = o.material; ledMat.emissiveIntensity = 0; ledMat.color.setHex(0x333333); }
        if (/_Kulp$/.test(o.name)) { o.userData.edgePos = o.position.clone(); o.userData.edgeScale = o.scale.clone(); handles.push(o); }
      }
      if (/^Cekmece_(Ust|Alt)$/.test(o.name)) drawers.push({ node: o, closedZ: o.position.z, open: false, t: 0 });
      if (o.name === 'Kapak_Mentese') lidPivot = o;
      if (o.name === 'Kart') card = o;
    });
    // Tek ortak gövde malzemesi: renk değiştirmek kolay olsun
    const shared = bodyMats.length ? bodyMats[0].material.clone() : new THREE.MeshStandardMaterial();
    shared.name = 'Govde';
    shared.normalScale = new THREE.Vector2(0.25, 0.25);   // damar kabartması hafif kalsın
    bodyMats.forEach(o => (o.material = shared));
    model.userData.bodyMat = shared;
    if (!card) { // kart modelde yoksa burada oluştur (beyaz, kredi kartı boyutunda)
      card = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.0025, 0.054),
        new THREE.MeshStandardMaterial({ color: 0xF4F4F6, roughness: 0.35 }));
      card.castShadow = true; card.position.set(0.46, 0.775, 0.22);
      model.add(card);
    }
    card.visible = false; card.userData.home = card.position.clone();
    scene.add(model);
    window.__k3d = { scene, model, camera, controls };
    applyFinish(currentFinish);
    host.classList.add('ready');
    setStatus('Komodini sürükleyerek döndürün. Çekmecelere tıklayın.');
  }, undefined, () => setStatus('3D model yüklenemedi. Sayfayı yenileyin.'));

  // ---- Renkler ----
  const finishes = {
    // handles: 'edge' = üst kenarda uzun kulp, 'center' = ön yüzün ortasında kısa çubuk kulp, false = kulpsuz
    mese:  { name: 'Meşe görünümlü', map: true,  color: 0xffffff, rough: 0.55, handles: 'edge' },
    gri:   { name: 'Gri',            map: false, color: 0x8A8B8D, rough: 0.5,  handles: 'center' },
    siyah: { name: 'Siyah',          map: false, color: 0x1C1C1C, rough: 0.6,  handles: false }
  };
  let currentFinish = 'mese';
  function applyFinish(k) {
    currentFinish = k;
    const f = finishes[k];
    host.querySelectorAll('[data-k3d-color]').forEach(b => b.setAttribute('aria-pressed', b.dataset.k3dColor === k ? 'true' : 'false'));
    const lbl = host.querySelector('#k3d-color'); if (lbl) lbl.textContent = f.name;
    if (!model) return;
    const m = model.userData.bodyMat;
    // renkler sRGB olarak verildi; three.js doğrusal renk beklediği için çeviriyoruz (yoksa açık görünür)
    m.map = f.map ? oakMap : null; m.normalMap = f.map ? oakNormal : null; m.color.setHex(f.color).convertSRGBToLinear(); m.roughness = f.rough; m.needsUpdate = true;
    handles.forEach(h => {
      h.visible = !!f.handles;
      h.position.copy(h.userData.edgePos);
      h.scale.copy(h.userData.edgeScale);
      if (f.handles === 'center') {          // gri: kulp çekmece önünün tam ortasında, daha kısa
        h.position.x = 0;
        h.position.y = 0;
        h.scale.x = h.userData.edgeScale.x * 0.55;
      }
    });
  }
  host.querySelectorAll('[data-k3d-color]').forEach(b => b.addEventListener('click', () => applyFinish(b.dataset.k3dColor)));
  window.k3dSetColor = applyFinish;

  // ---- Etkileşimler ----
  const stopAuto = () => (controls.autoRotate = false);
  function toggleDrawer(d) {
    d.open = !d.open; stopAuto();
    setStatus(d.open ? 'Çekmece açıldı. Kapatmak için tekrar tıklayın.' : 'Çekmece kapandı.');
  }
  function openWithCard() {
    if (!model || lidTarget === 1 || cardAnim) return;
    stopAuto();
    if (card) card.visible = true;
    cardAnim = { t: 0, unlocked: false };
    lidBtn.disabled = true;
    setStatus('Kart okutuluyor…');
  }
  function closeLid() {
    lidTarget = 0;
    if (ledMat) { ledMat.emissiveIntensity = 0; ledMat.color.setHex(0x333333); }
    lidBtn.textContent = 'Kartı okut, gizli bölmeyi aç'; lidBtn.dataset.state = 'closed';
    setStatus('Kapak kapandı, gizli bölme kilitlendi.');
  }
  lidBtn.addEventListener('click', () => (lidBtn.dataset.state === 'open' ? closeLid() : openWithCard()));
  host.querySelector('#k3d-drawers').addEventListener('click', () => {
    const open = drawers.some(d => !d.open);
    drawers.forEach(d => (d.open = open)); stopAuto();
    setStatus(open ? 'Çekmeceler açıldı.' : 'Çekmeceler kapandı.');
  });
  host.querySelector('#k3d-reset').addEventListener('click', () => {
    userMoved = false; camera.position.copy(HOME.pos); controls.target.copy(HOME.target);
    drawers.forEach(d => (d.open = false));
    if (lidTarget) closeLid();
    controls.autoRotate = !reduce;
    setStatus('Görünüm sıfırlandı.');
  });

  // tıklama ile çekmece/kapak seçimi
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  function pick(e) {
    if (!model) return null;
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    for (const h of ray.intersectObject(model, true)) {
      for (let o = h.object; o; o = o.parent) {
        const d = drawers.find(x => x.node === o);
        if (d) return { drawer: d };
        if (o === lidPivot) return { lid: true };
      }
      return null; // en öndeki nesne gövde ise hiçbir şey seçme
    }
    return null;
  }
  let down = null;
  renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; stopAuto(); });
  renderer.domElement.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const p = pick(e);
    if (p && p.drawer) toggleDrawer(p.drawer);
    else if (p && p.lid) { lidTarget === 0 ? openWithCard() : closeLid(); }
  });
  renderer.domElement.addEventListener('pointermove', e => {
    if (e.buttons) return;
    renderer.domElement.style.cursor = pick(e) ? 'pointer' : 'grab';
  });

  // ---- Boyut ve döngü ----
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    // dar/kare ekranlarda (telefon) kamerayı geri çek ki komodin tamamen sığsın
    const k = camera.aspect < 1.2 ? 1.1 : 1;
    HOME.pos.copy(HOME_BASE).sub(HOME.target).multiplyScalar(k).add(HOME.target);
    if (!userMoved) camera.position.copy(HOME.pos);
  }
  window.addEventListener('resize', resize);
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);

  let visible = true, last = performance.now();
  if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(host);

  const CARD_TOUCH = new THREE.Vector3(0.135, 0.592, 0.14);
  const OPEN_DIST = 0.26, LID_ANGLE = -1.22;

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!visible) return;
    const sp = reduce ? 30 : 2.4;

    drawers.forEach(d => {
      d.t = Math.max(0, Math.min(1, d.t + (d.open ? 1 : -1) * dt * sp));
      d.node.position.z = d.closedZ + ease(d.t) * OPEN_DIST;
    });

    if (cardAnim && card) {
      cardAnim.t = Math.min(1, cardAnim.t + dt * (reduce ? 10 : 0.8));
      const t = cardAnim.t;
      const p = t < 0.5 ? ease(t / 0.5) : 1 - ease((t - 0.5) / 0.5);
      card.position.lerpVectors(card.userData.home, CARD_TOUCH, p);
      if (t >= 0.5 && !cardAnim.unlocked) {
        cardAnim.unlocked = true; lidTarget = 1;
        if (ledMat) { ledMat.color.setHex(0x2EE66B); ledMat.emissive.setHex(0x22FF66); ledMat.emissiveIntensity = 2; }
        setStatus('Kilit açıldı, gizli bölme açılıyor!');
      }
      if (t >= 1) {
        cardAnim = null; card.visible = false; lidBtn.disabled = false;
        lidBtn.textContent = 'Kapağı kapat'; lidBtn.dataset.state = 'open';
        setStatus('Gizli bölme açık. Kilit ünitesi kapağın iç yüzünde.');
      }
    }
    if (lidPivot) {
      lidT += (lidTarget - lidT) * Math.min(1, dt * (reduce ? 30 : 3.2));
      lidPivot.rotation.x = ease(Math.max(0, Math.min(1, lidT))) * LID_ANGLE;
    }

    controls.update();
    renderer.render(scene, camera);
  }
  resize();
  requestAnimationFrame(tick);
})();
