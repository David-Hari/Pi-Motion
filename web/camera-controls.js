const controls = [
	'awb_mode', 'exposure_mode', 'exposure_compensation',
	'brightness', 'contrast', 'saturation', 'iso', 'sharpness',
	'hflip', 'vflip', 'rotation', 'video_denoise', 'annotate_text_size'
];

let pending = {};
let lastSend = 0;
const minInterval = 500; // ms

// Used to serialise the movement requests so that multiple button clicks don't result in overlapping HTTP requests.
// Each new request extends the promise chain, regardless of whether the previous one has already completed.
let movementRequest = Promise.resolve();

cameraPositionDelta = 5; // Degrees to move by when button pressed


// Fetch camera settings and populate UI
function getValues() {
	fetch('/controls/settings')
		.then(r => r.json())
		.then(values => {
			for (const k in values) {
				const el = document.getElementById(k);
				if (!el) {
					continue;
				}

				if (el.type === 'checkbox') {
					el.checked = values[k];
				}
				else {
					el.value = values[k];
				}
			}
		});
}


function queueSend(key, value) {
	pending[key] = value;
	const now = Date.now();
	if (now - lastSend >= minInterval) {
		sendSettingsUpdate(pending);
		lastSend = Date.now();
		pending = {};
	}
	else {
		// schedule a send at next allowed time
		clearTimeout(queueSend.timer);
		queueSend.timer = setTimeout(sendSettingsUpdate, minInterval - (now - lastSend), pending);
	}
}


function sendSettingsUpdate(data) {
	fetch('/controls/settings', {
		method: 'POST',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify(data)
	});
}


function setCameraPosition(data) {
	movementRequest = movementRequest
		.then(() => fetch('/controls/position', {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			body: JSON.stringify(data)
		}));
}


function startCameraMovement(axis, direction) {
	movementRequest = movementRequest
		.then(() => fetch('/controls/move/start', {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			body: JSON.stringify({ axis, direction })
		}));
}


function stopCameraMovement() {
	for (const button of document.querySelectorAll('#movement-controls button.active')) {
		button.classList.remove('active');
	}
    movementRequest = movementRequest
        .catch(() => {})   // Recover the promise chain if the previous request failed
        .then(() => fetch('/controls/move/stop', {
            method: 'POST',

            // This tells the browser to try to complete the request even if the page is unloaded or navigated away from.
            // Otherwise the browser might cancel the pending request when the page closes, potentially leaving the servo moving.
            keepalive: true
        }));
}


function registerCameraMoveButton(btnSelector, axis, direction) {
	const button = document.querySelector(btnSelector);
	button.addEventListener('pointerdown', event => {
		event.preventDefault();
		if (button.classList.contains('active')) {
			return;
		}

		button.classList.add('active');
		button.setPointerCapture(event.pointerId);
		startCameraMovement(axis, direction);
	});

	const stop = event => {
		event.preventDefault();
		if (!button.classList.contains('active')) {
			return;
		}
		stopCameraMovement();
	};

	button.addEventListener('pointerup', stop);
	button.addEventListener('pointercancel', stop);
	button.addEventListener('lostpointercapture', stop);
}


getValues();

for (const id of controls) {
	const element = document.getElementById(id);
	if (!element) {
		continue;
	}

	// For sliders, use input event (fires while sliding) and throttle to at most 2 updates per second
	if (element.type === 'range') {
		element.addEventListener('input', ev => {
			queueSend(ev.target.id, Number(ev.target.value));
		});
	}
	else if (element.type === 'checkbox') {
		element.addEventListener('change', ev => {
			sendSettingsUpdate({ [ev.target.id]: ev.target.checked });
		});
	}
	else if (element.type === 'number') {
		element.addEventListener('change', ev => {
			sendSettingsUpdate({ [ev.target.id]: Number(ev.target.value) });
		});
	}
	else {
		element.addEventListener('change', ev => {
			sendSettingsUpdate({ [ev.target.id]: ev.target.value });
		});
	}
}

registerCameraMoveButton('#movement-controls button.up',   'pan',  1);
registerCameraMoveButton('#movement-controls button.down', 'pan', -1);
registerCameraMoveButton('#movement-controls button.left', 'tilt',-1);
registerCameraMoveButton('#movement-controls button.right','tilt', 1);

document.querySelector('#movement-controls button.center').addEventListener('click', () => {
	setCameraPosition({ 'pan': 0, 'tilt': 0 });
});

window.addEventListener('blur', stopCameraMovement);
document.addEventListener('visibilitychange', () => {
	if (document.hidden) {
		stopCameraMovement();
	}
});
window.addEventListener('pagehide', stopCameraMovement);