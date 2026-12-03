(() => {
  'use strict';

  const simulator = document.getElementById('sim');
  const dial = document.querySelector('[data-light-dial]');
  const knob = dial?.querySelector('[data-light-knob]');
  if (!simulator || !knob) return;

  const detents = [
    { position: 'off', degrees: -48, label: '关闭' },
    { position: 'side', degrees: 0, label: '示廓灯' },
    { position: 'low', degrees: 48, label: '近光灯' },
  ];
  for (const detent of detents) {
    detent.button = dial.querySelector(`[data-action="lamp:${detent.position}"]`);
  }

  const lastIndex = detents.length - 1;
  let selectedIndex = 0;
  let drag = null;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const pointerAngle = (x, y) => Math.atan2(x, -y) * (180 / Math.PI);

  knob.setAttribute('role', 'slider');
  knob.setAttribute('aria-valuemin', '0');
  knob.setAttribute('aria-valuemax', String(lastIndex));

  function paintAngle(degrees) {
    dial.style.setProperty('--lamp-angle', `${degrees}deg`);
  }

  function syncFromVehicle() {
    const position = simulator.dataset.baseLamp || simulator.dataset.lamp;
    const index = detents.findIndex((detent) => detent.position === position);
    if (index >= 0) selectedIndex = index;
    const selected = detents[selectedIndex];
    if (!drag) paintAngle(selected.degrees);
    dial.dataset.lightPosition = selected.position;
    knob.setAttribute('aria-valuenow', String(selectedIndex));
    knob.setAttribute('aria-valuetext', selected.label);
    detents.forEach((detent) => {
      if (detent === selected) detent.button?.setAttribute('aria-current', 'true');
      else detent.button?.removeAttribute('aria-current');
    });
  }

  function commit(index) {
    detents[clamp(index, 0, lastIndex)].button?.click();
    syncFromVehicle();
  }

  knob.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    const bounds = knob.getBoundingClientRect();
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    const x = event.clientX - centerX;
    const y = event.clientY - centerY;
    const deadZone = Math.min(bounds.width, bounds.height) * .16;
    drag = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY, centerX, centerY, deadZone,
      width: bounds.width, radial: Math.hypot(x, y) > deadZone,
      pointerAngle: pointerAngle(x, y), degrees: detents[selectedIndex].degrees, moved: false,
    };
    knob.setPointerCapture(event.pointerId);
  });

  function updateDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const travelX = event.clientX - drag.startX;
    const travelY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(travelX, travelY) < 5) return;
    drag.moved = true;
    dial.dataset.lightTurning = 'true';

    if (drag.radial) {
      const x = event.clientX - drag.centerX;
      const y = event.clientY - drag.centerY;
      if (Math.hypot(x, y) <= drag.deadZone) return;
      const nextAngle = pointerAngle(x, y);
      drag.degrees += (nextAngle - drag.pointerAngle + 540) % 360 - 180;
      drag.pointerAngle = nextAngle;
    } else {
      drag.degrees = detents[selectedIndex].degrees + travelX * 120 / Math.max(drag.width, 1);
    }
    drag.degrees = clamp(drag.degrees, detents[0].degrees, detents[lastIndex].degrees);
    paintAngle(drag.degrees);
  }

  function finish(event, canceled) {
    if (!drag || event.pointerId !== drag.id) return;
    if (!canceled) updateDrag(event);
    const { moved, degrees } = drag;
    drag = null;
    delete dial.dataset.lightTurning;
    if (!canceled && moved) {
      window.KE3Player?.suppressPointerClick(event);
      const closest = detents.reduce((best, detent, index) => (
        Math.abs(detent.degrees - degrees) < Math.abs(detents[best].degrees - degrees) ? index : best
      ), 0);
      commit(closest);
    } else syncFromVehicle();
  }

  knob.addEventListener('pointermove', updateDrag);
  knob.addEventListener('pointerup', (event) => finish(event, false));
  knob.addEventListener('pointercancel', (event) => finish(event, true));
  knob.addEventListener('lostpointercapture', (event) => finish(event, true));
  knob.addEventListener('keydown', (event) => {
    const targets = {
      ArrowLeft: selectedIndex - 1,
      ArrowDown: selectedIndex - 1,
      ArrowRight: selectedIndex + 1,
      ArrowUp: selectedIndex + 1,
      Home: 0,
      End: lastIndex,
      Enter: selectedIndex,
      ' ': selectedIndex,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) commit(targets[event.key]);
  });

  new MutationObserver(syncFromVehicle).observe(simulator, {
    attributes: true,
    attributeFilter: ['data-base-lamp', 'data-lamp'],
  });
  syncFromVehicle();
})();
