# Run with Godot --headless --path <imported platformer copy> --script <this file>.
extends SceneTree

var failures := 0

func _initialize() -> void:
	run.call_deferred()

func button(index: JoyButton, pressed: bool) -> void:
	var event := InputEventJoypadButton.new()
	event.device = 2
	event.button_index = index
	event.pressed = pressed
	Input.parse_input_event(event)
	Input.flush_buffered_events()

func stick(value: float) -> void:
	var event := InputEventJoypadMotion.new()
	event.device = 2
	event.axis = JOY_AXIS_LEFT_X
	event.axis_value = value
	Input.parse_input_event(event)
	Input.flush_buffered_events()

func ticks(count: int) -> void:
	for i in count:
		await physics_frame

func check(ok: bool, description: String) -> void:
	if ok:
		print("PASS ", description)
	else:
		failures += 1
		push_error(description)

func run() -> void:
	change_scene_to_file("res://Main.tscn")
	await scene_changed
	await ticks(20)
	var game = current_scene
	var x: float = game.player.position.x
	for direction in [1, -1]:
		stick(direction)
		await ticks(4)
		stick(0)
		check((game.player.position.x - x) * direction > 5, "left stick direction %d" % direction)
		x = game.player.position.x
		var index := JOY_BUTTON_DPAD_RIGHT if direction == 1 else JOY_BUTTON_DPAD_LEFT
		button(index, true)
		await ticks(4)
		button(index, false)
		check((game.player.position.x - x) * direction > 5, "D-pad direction %d" % direction)
		x = game.player.position.x

	# These launch positions belong to the unmodified template's two gaps.
	stick(1)
	var launches := [335.0, 690.0]
	for i in 350:
		if not launches.is_empty() and game.player.position.x >= launches[0]:
			launches.pop_front()
			button(JOY_BUTTON_A, true)
			await ticks(2)
			button(JOY_BUTTON_A, false)
			check(game.player.velocity.y < 0, "south button jumped")
		await physics_frame
		if game.won or game.lost:
			break
	stick(0)
	check(game.won, "reached flag with joystick inputs")
	if game.won:
		button(JOY_BUTTON_A, true)
		await ticks(4)
		button(JOY_BUTTON_A, false)
		check(current_scene != null and current_scene != game and not current_scene.won, "south button replayed win")

	# Run off the side, then check the same button restarts after a loss.
	game = current_scene
	stick(-1)
	for i in 180:
		await physics_frame
		if game.lost:
			break
	stick(0)
	check(game.lost, "fall triggered loss")
	button(JOY_BUTTON_A, true)
	await ticks(4)
	button(JOY_BUTTON_A, false)
	check(current_scene != null and current_scene != game and not current_scene.lost, "south button restarted loss")
	quit(1 if failures else 0)
