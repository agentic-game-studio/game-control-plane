extends Node2D

const MOVE_HINT := "← → / D-pad / stick  Move       Space / ↑ / A  Jump"

const Level = preload("res://Level.gd")
const Runner = preload("res://Player.gd")
const Controller = preload("res://QABotController.gd")
const Frame = preload("res://GameFrame.gd")

var level: Level
var previous_level: Level
var next_level: Level
var endless := false
var run_started := false
var laps := 0
var banked_points := 0
var player: Runner
var bot := Controller.new()
var frame := Frame.new()
var display_texture: ImageTexture
var spec: Dictionary
var goal: Vector2
var spawn: Vector2
var qa := false
var attempt := 1
var step := 0
var elapsed := 0.0
var next_sample := 0.1
var telemetry: FileAccess
var won := false
var lost := false
var ceiling_hit := false
var finished := false
var stuck := 0.0
var progress_position := Vector2.ZERO
var miss_image: Image
var miss_position: Vector2
var miss_step := 0
var compare_step := 0
var compare_camera := Vector2.ZERO
var status_label: Label
var touch_controls: JavaScriptObject
var touch_callback: JavaScriptObject
var ad_host: JavaScriptObject
var visibility_callback: JavaScriptObject
var touch_direction := 0.0
var touch_jump := false
var touch_restart := false

func _ready() -> void:
	var flags := OS.get_cmdline_user_args()
	qa = "--qa-mode" in flags
	for flag in flags:
		if flag.begins_with("--compare-step="):
			compare_step = flag.trim_prefix("--compare-step=").to_int()
		elif flag.begins_with("--compare-x="):
			compare_camera.x = flag.trim_prefix("--compare-x=").to_float()
		elif flag.begins_with("--compare-y="):
			compare_camera.y = flag.trim_prefix("--compare-y=").to_float()
		elif flag.begins_with("--attempt="):
			attempt = flag.trim_prefix("--attempt=").to_int()
	# Keep the same simulation delta when the runner fast-forwards game time.
	if qa:
		Engine.physics_ticks_per_second = roundi(60 * Engine.time_scale)
	var data: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://level_spec.json"))
	if not data is Dictionary:
		abort_run("Could not read level_spec.json as a JSON object.")
		return
	spec = data
	endless = spec.template == "endless_runner"
	run_started = qa or not endless
	if not frame.configure(spec):
		abort_run("Failed to load template textures.")
		return
	spawn = point(spec.level.spawnPoint)
	goal = point(spec.level.goalPoint)
	level = make_level(0)
	if endless:
		next_level = make_level(spec.level.widthPx)
	player = Runner.new()
	player.configure(spec)
	player.position = spawn
	add_child(player)
	progress_position = spawn
	if qa:
		telemetry = FileAccess.open("res://telemetry.jsonl", FileAccess.WRITE)
		if telemetry == null:
			abort_run("Could not open telemetry.jsonl.")
		else:
			sample("")
	else:
		var sprite := Sprite2D.new()
		display_texture = ImageTexture.create_from_image(frame.image)
		sprite.texture = display_texture
		sprite.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		sprite.centered = false
		add_child(sprite)
		status_label = Label.new()
		status_label.position = Vector2(16, 23)
		status_label.add_theme_font_size_override("font_size", 14)
		status_label.text = "Space / A to start running" if endless else MOVE_HINT + "       Reach the flag"
		add_child(status_label)
		if OS.has_feature("web"):
			if JavaScriptBridge.eval("typeof window.studioPlayableAd === 'object'"):
				ad_host = JavaScriptBridge.get_interface("studioPlayableAd")
				visibility_callback = JavaScriptBridge.create_callback(_on_ad_visibility)
				ad_host.onVisibility(visibility_callback)
			JavaScriptBridge.eval(FileAccess.get_file_as_string("res://web-touch.js"), true)
			touch_callback = JavaScriptBridge.create_callback(_on_touch)
			touch_controls = JavaScriptBridge.get_interface("window").installPlatformerTouch(touch_callback, endless)
			if touch_controls != null:
				status_label.text = "" if endless else "Reach the flag"
		draw_frame()

func make_level(offset: float) -> Level:
	var chunk := Level.new()
	chunk.position.x = offset
	chunk.configure(spec)
	add_child(chunk)
	return chunk

func advance_course() -> void:
	var width := float(spec.level.widthPx)
	if previous_level != null:
		remove_child(previous_level)
		previous_level.queue_free()
	banked_points += level.points
	previous_level = level
	previous_level.position.x = -width
	level = next_level
	level.position.x = 0
	next_level = make_level(width)
	player.position.x -= width
	laps += 1
	# Keep the active jump for failure reporting if the player falls after crossing the seam.
	bot.floor_id = ""

func distance_run() -> int:
	return floori(laps * float(spec.level.widthPx) + player.position.x - spawn.x)

func _on_touch(arguments: Array) -> void:
	match arguments[0]:
		"move": touch_direction = float(arguments[1])
		"jump": touch_jump = true
		"restart": touch_restart = true

func _on_ad_visibility(arguments: Array) -> void:
	get_tree().paused = not bool(arguments[0])
	if get_tree().paused:
		touch_direction = 0.0
		touch_jump = false
		touch_restart = false

func _exit_tree() -> void:
	if ad_host != null:
		ad_host.clearVisibilityListener()
	if touch_controls != null:
		touch_controls.destroy()

func point(data: Dictionary) -> Vector2:
	return Vector2(data.x, data.y)

func coords(value: Vector2) -> Dictionary:
	return {"x": value.x, "y": value.y}

func draw_frame() -> void:
	frame.render(spec, level, player, elapsed, goal, won, previous_level, next_level)
	if display_texture:
		display_texture.update(frame.image)

func _physics_process(delta: float) -> void:
	if finished:
		return
	if touch_restart:
		get_tree().reload_current_scene()
		return
	elapsed += delta
	step += 1
	var jump_or_replay := Input.is_action_just_pressed("ui_accept") or Input.is_action_just_pressed("gamepad_south")
	if won or lost:
		if jump_or_replay:
			get_tree().reload_current_scene()
		return
	if not run_started:
		if not (jump_or_replay or touch_jump or Input.is_action_just_pressed("ui_up")):
			return
		run_started = true
		touch_jump = false
		if touch_controls != null:
			touch_controls.started()
	level.tick(elapsed)
	if endless:
		next_level.tick(elapsed)
	var input: Vector2
	if qa:
		var target := Vector2(spec.level.widthPx + spawn.x, spawn.y) if endless else goal
		input = bot.controls(player, spec.physics, level, target, elapsed, next_level)
	else:
		input.x = clampf(Input.get_axis("ui_left", "ui_right") + touch_direction, -1.0, 1.0)
		input.y = float(touch_jump or jump_or_replay or Input.is_action_just_pressed("ui_up"))
		touch_jump = false
	player.advance(1.0 if endless else input.x, input.y != 0, delta)
	if endless and player.position.x >= spec.level.widthPx:
		advance_course()
	var world_box := Rect2(player.position + player.bounds.position, player.bounds.size)
	level.collect(world_box)
	var hazard: bool = level.hazard_contact(player, world_box)
	var fell := player.position.y > float(spec.level.heightPx)
	if endless:
		won = qa and distance_run() >= 2 * spec.level.widthPx and player.is_on_floor() and not hazard
	else:
		won = not hazard and world_box.has_point(goal)
	if player.is_on_floor():
		ceiling_hit = false
	elif player.is_on_ceiling():
		ceiling_hit = true
	if not qa:
		if endless:
			lost = hazard or fell
			var score := "%d px  ·  %d points" % [distance_run(), banked_points + level.points]
			if touch_controls != null:
				touch_controls.finish(score + ("  ·  Restart to run again" if lost else ""))
			else:
				status_label.text = score + ("  ·  Space / A to replay" if lost else "  ·  Space / A to jump")
		elif touch_controls != null:
			status_label.text = "%d points" % level.points
			if won or hazard or fell:
				lost = not won
				var outcome := "Goal reached!" if won else "Try again."
				touch_controls.finish("%s %d points. Tap Restart to play again." % [outcome, level.points])
		elif won:
			status_label.text = "Goal reached!       %d points       Space / A to play again" % level.points
		elif hazard or fell:
			lost = true
			status_label.text = "Try again       %d points       Space / A to restart" % level.points
		elif not spec.level.collectibles.is_empty():
			status_label.text = "%d points       %s" % [level.points, MOVE_HINT]
		draw_frame()
		return
	if step == compare_step:
		frame.render(spec, level, player, elapsed, goal, won, previous_level, next_level, compare_camera)
		if frame.image.save_png("res://qa_repair_frame.png") != OK:
			abort_run("Could not save repair comparison.")
			return
	if progress_position.distance_to(player.position) > 8:
		progress_position = player.position
		stuck = 0
	else:
		stuck += delta
	if elapsed + 0.000001 >= next_sample:
		sample("")
		next_sample += 0.1
	if won:
		end_qa("")
		return
	if player.is_on_floor():
		miss_image = null
	elif not bot.launch.is_empty() and not bot.destination.is_empty() and miss_image == null:
		# Save the first missed landing, while both the runner and the far ledge are visible.
		if player.velocity.y > 0 and world_box.end.y > float(bot.destination.y) + 5:
			draw_frame()
			miss_image = frame.image.duplicate()
			miss_position = player.position
			miss_step = step
	if hazard:
		end_qa("HAZARD_UNAVOIDABLE")
	elif fell:
		var has_jump := not bot.launch.is_empty() and not bot.destination.is_empty()
		if ceiling_hit:
			end_qa("CEILING_BLOCK")
		elif has_jump and not bot.can_jump(bot.launch, bot.destination, spec.physics):
			end_qa("UNREACHABLE_GAP")
		else:
			end_qa("SOFT_LOCK")
	elif stuck >= 1.5:
		end_qa("SOFT_LOCK")
	elif elapsed >= float(spec.qaConfig.maxPlaytestSeconds):
		end_qa("TIMEOUT")

func sample(cause: String) -> void:
	telemetry.store_line(JSON.stringify({
		"timestamp": snappedf(elapsed, 0.0001), "playerPos": coords(player.position),
		"state": "goal" if won else ("ground" if player.is_on_floor() else "air"),
		"stuckCounter": roundi(stuck * 60), "deathCause": cause,
	}))

func end_qa(failure: String) -> void:
	finished = true
	sample(failure)
	telemetry.close()
	var report := {
		"passed": won, "attempt": attempt,
		"telemetrySummary": "%s in %.2f simulated seconds (%d physics steps)." % ["Goal reached" if won else failure, elapsed, step],
	}
	if endless and won:
		report.telemetrySummary = "Completed %d runner laps (%d px) in %.2f simulated seconds." % [laps, distance_run(), elapsed]
	if failure != "":
		report.failureType = failure
		if failure == "UNREACHABLE_GAP":
			report.offendingPlatformIds = [bot.launch.id, bot.destination.id]
		if failure != "UNREACHABLE_GAP" or miss_image == null:
			draw_frame()
			miss_image = frame.image
			miss_position = player.position
			miss_step = step
		report.failedAtCoords = coords(miss_position)
		report.failureCaptureStep = miss_step
		report.screenshotUrl = "qa_failure_frame.png"
		if miss_image.save_png("res://qa_failure_frame.png") != OK:
			abort_run("Could not save failure frame.")
			return
	var file := FileAccess.open("res://qa_report.json", FileAccess.WRITE)
	if file == null:
		abort_run("Could not write QA report.")
		return
	file.store_line(JSON.stringify(report))
	file.close()
	get_tree().quit(0)

func abort_run(message: String) -> void:
	finished = true
	push_error(message)
	get_tree().quit(1)
