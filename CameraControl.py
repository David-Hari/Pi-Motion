import time
import threading
from typing import Optional
from dataclasses import dataclass
from picamerax import PiCamera
from rpi_hardware_pwm import HardwarePWM


# These settings must be explicitly set when setting up the camera and cannot be changed after
CAMERA_SETTINGS_TO_IGNORE = {'width', 'height', 'sensor_mode', 'framerate', 'bitrate'}

camera = None


def set_camera(cam: PiCamera):
	global camera
	camera = cam


def get_settings(settings):
	""" Return a dict containing the values of the settings in the given list """
	return {key: getattr(camera, key) for key in settings if key not in CAMERA_SETTINGS_TO_IGNORE}


def apply_settings(settings: dict):
	""" Iterate over all the settings in the given dictionary and set the property with the same name in the camera object """
	for key in settings:
		if key in CAMERA_SETTINGS_TO_IGNORE or settings[key] is None:
			continue
		setattr(camera, key, settings[key])



class Servo:
	min_angle = -90
	max_angle = 90

	def __init__(self, channel, min_pulse, max_pulse):
		self.pwm = HardwarePWM(pwm_channel=channel, hz=50, chip=0)
		self.started = False
		self.angle = 0
		self.min_pulse = min_pulse
		self.max_pulse = max_pulse


	def start(self):
		if not self.started:
			self.pwm.start(self.duty_cycle())
			self.started = True


	def stop(self):
		if self.started:
			self.pwm.stop()
			self.started = False


	def set_angle(self, angle):
		angle = max(self.min_angle, min(self.max_angle, angle))
		self.angle = angle

		if self.started:
			self.pwm.change_duty_cycle(self.duty_cycle())


	def duty_cycle(self):
		ratio = (self.angle - self.min_angle) / (self.max_angle - self.min_angle)
		pulse = self.min_pulse + ratio * (self.max_pulse - self.min_pulse)
		return pulse / 20000 * 100


@dataclass
class Movement:
	axis: Optional[str] = None
	direction: int = 0


servos: dict[str, Optional[Servo]] = { 'pan': None, 'tilt': None }
active_movement = Movement()
movement_lock = threading.Lock()
movement_stop = threading.Event()
movement_thread: Optional[threading.Thread] = None

MOVEMENT_SPEED = 30.0     # Degrees per second
MOVEMENT_INTERVAL = 0.02  # Seconds per update


def initialize_servos():
	""" Initialise and enable the pan and tilt servos. """
	global servos

	# Min pulse should be 500 microseconds, but I found that sends it too far and starts jittering
	servos['pan'] = Servo(0, 650, 2500)
	servos['tilt'] = Servo(1, 650, 2500)

	try:
		servos['pan'].start()
		servos['tilt'].start()
	except Exception:
		servos['pan'].stop()
		servos['tilt'].stop()
		servos['pan'] = None
		servos['tilt'] = None
		raise


def disable_servos():
	""" Disable both servo PWM outputs. """
	if servos['pan'] is not None:
		servos['pan'].stop()
	if servos['tilt'] is not None:
		servos['tilt'].stop()


def set_position(pan, tilt):
	""" Set pan and tilt angles in degrees, clamped to the servo limits. """
	if servos['pan'] is None or servos['tilt'] is None:
		raise RuntimeError('Servos have not been initialised')

	servos['pan'].set_angle(pan)
	servos['tilt'].set_angle(tilt)


def movement_loop():
	last_update = time.monotonic()
	while not movement_stop.wait(MOVEMENT_INTERVAL):
		now = time.monotonic()
		elapsed = now - last_update
		last_update = now

		with movement_lock:
			if active_movement.axis is not None and active_movement.direction:
				servo = servos[active_movement.axis]
				target = servo.angle + active_movement.direction * MOVEMENT_SPEED * elapsed
				servo.set_angle(target)
				if target <= servo.min_angle or target >= servo.max_angle:
					movement_stop.set()
					active_movement.axis = None
					active_movement.direction = 0


def start_moving(axis: str, direction: int):
	global movement_thread

	if axis not in servos:
		raise ValueError(f'Invalid servo axis: {axis}')
	if direction not in (-1, 1):
		raise ValueError('Direction must be -1 or 1')

	with movement_lock:
		active_movement.axis = axis
		active_movement.direction = direction

		if movement_stop.is_set() and movement_thread is not None:
			movement_thread.join()

		if movement_thread is None or not movement_thread.is_alive():
			movement_stop.clear()
			movement_thread = threading.Thread(target=movement_loop, daemon=True)
			movement_thread.start()


def stop_moving():
	movement_stop.set()
	if movement_thread is not None:
		movement_thread.join(timeout=1)
		active_movement.axis = None
		active_movement.direction = 0
