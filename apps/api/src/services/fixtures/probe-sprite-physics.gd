extends SceneTree

func _initialize() -> void:
	probe.call_deferred()

func probe() -> void:
	var game = load("res://Main.tscn").instantiate()
	root.add_child(game)
	for tick in range(180):
		await physics_frame
		if game.player.is_on_floor():
			break
	if not game.player.is_on_floor():
		push_error("Player never landed")
		quit(1)
		return
	var actor = game.player
	var collider: CollisionShape2D = actor.get_child(0)
	var floor_body: PhysicsBody2D = actor.floor_body()
	var floor_collider: CollisionShape2D = floor_body.get_child(0)
	var floor_y: float = floor_collider.global_position.y - floor_collider.shape.size.y / 2.0
	var frames: Array[Dictionary] = []
	for index in range(game.frame.sheet.get_width() / 64):
		var tile: Image = game.frame.sheet.get_region(Rect2i(index * 64, 0, 64, 64))
		frames.append(bounds(tile.get_used_rect()))
	var enemy: Rect2 = game.level.enemy_bounds
	var result := {
		"elapsed": game.elapsed,
		"frames": frames,
		"center": [collider.position.x, collider.position.y],
		"size": [collider.shape.size.x, collider.shape.size.y],
		"floorY": floor_y,
		"playerY": actor.global_position.y,
		"worldFeetY": collider.global_position.y + collider.shape.size.y / 2.0,
		"enemyBox": [enemy.position.x, enemy.position.y, enemy.size.x, enemy.size.y],
	}
	game.draw_frame()
	if game.frame.image.save_png("res://landed.png") != OK:
		quit(1)
		return
	# Render the same tick without the player to isolate its visible pixels.
	var sheet: Image = game.frame.sheet
	game.frame.sheet = Image.create_empty(sheet.get_width(), sheet.get_height(), false, Image.FORMAT_RGBA8)
	game.draw_frame()
	if game.frame.image.save_png("res://empty-stage.png") != OK:
		quit(1)
		return
	print("SPRITE_PROBE=", JSON.stringify(result))
	quit(0)

func bounds(box: Rect2i) -> Dictionary:
	return {"offsetX": box.position.x, "offsetY": box.position.y, "width": box.size.x, "height": box.size.y}
