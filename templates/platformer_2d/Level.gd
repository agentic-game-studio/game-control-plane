extends Node2D

var world: Dictionary
var platforms: Array
var moving: Array[Dictionary] = []
var enemies: Array[Dictionary] = []
var collectibles: Array
var points := 0
var enemy_bounds: Rect2

func configure(spec: Dictionary) -> void:
	world = spec.level
	platforms = world.platforms.duplicate(true)
	var box: Dictionary = spec.assets.enemySprite.hitbox
	var size := Vector2(spec.assets.enemySprite.frameWidth, spec.assets.enemySprite.frameHeight)
	enemy_bounds = Rect2(Vector2(box.offsetX, box.offsetY) - size / 2, Vector2(box.width, box.height))
	for platform in platforms:
		var body: PhysicsBody2D
		if platform.type == "moving":
			body = AnimatableBody2D.new()
			body.sync_to_physics = false
			# IR v1 supplies no motion curve. All moving platforms follow the same horizontal sine.
			moving.append({"platform": platform, "originX": platform.x, "body": body})
		else:
			body = StaticBody2D.new()
		var collider := CollisionShape2D.new()
		var shape := RectangleShape2D.new()
		shape.size = Vector2(platform.width, platform.height)
		collider.shape = shape
		body.position = Vector2(platform.x, platform.y) + shape.size * 0.5
		body.set_meta("platform", platform)
		body.add_child(collider)
		add_child(body)
	for enemy in world.enemies:
		enemies.append({"origin": Vector2(enemy.x, enemy.y), "position": Vector2(enemy.x, enemy.y), "patrol": enemy.patrolRangePx})
	collectibles = world.collectibles.duplicate()

func tick(elapsed: float) -> void:
	for mover in moving:
		var p: Dictionary = mover.platform
		p.x = clampf(float(mover.originX) + 32.0 * sin(1.5 * elapsed), 0.0, float(world.widthPx - p.width))
		mover.body.position.x = p.x + p.width / 2.0
	for enemy in enemies:
		var x := float(enemy.origin.x) + float(enemy.patrol) * sin(elapsed * 1.75)
		enemy.position = Vector2(clampf(x, 0, world.widthPx), enemy.origin.y)

func collect(box: Rect2) -> void:
	for index in range(collectibles.size() - 1, -1, -1):
		var item: Dictionary = collectibles[index]
		if box.intersects(Rect2(Vector2(item.x, item.y) - Vector2(5, 5), Vector2(10, 10))):
			points += int(item.points)
			collectibles.remove_at(index)

func hazard_contact(player, box: Rect2) -> bool:
	for i in player.get_slide_collision_count():
		var body: Object = player.get_slide_collision(i).get_collider()
		if body and body.has_meta("platform") and body.get_meta("platform").type == "hazard":
			return true
	for enemy in enemies:
		if box.intersects(Rect2(enemy.position + enemy_bounds.position, enemy_bounds.size)):
			return true
	return false
