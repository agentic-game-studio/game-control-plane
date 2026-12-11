extends CharacterBody2D

var tuning: Dictionary
var bounds: Rect2

func configure(spec: Dictionary) -> void:
	tuning = spec.physics
	var box: Dictionary = spec.assets.playerSprite.hitbox
	var frame := Vector2(spec.assets.playerSprite.frameWidth, spec.assets.playerSprite.frameHeight)
	bounds = Rect2(Vector2(box.offsetX, box.offsetY) - frame / 2, Vector2(box.width, box.height))
	var collider := CollisionShape2D.new()
	var shape := RectangleShape2D.new()
	shape.size = bounds.size
	collider.position = bounds.get_center()
	collider.shape = shape
	add_child(collider)

func advance(direction: float, jump: bool, delta: float) -> void:
	velocity.x = direction * float(tuning.playerSpeed)
	if jump and is_on_floor():
		velocity.y = float(tuning.jumpVelocity)
	else:
		velocity.y += float(tuning.gravity) * delta
	move_and_slide()

func floor_body() -> Object:
	for i in get_slide_collision_count():
		var collision := get_slide_collision(i)
		if collision.get_normal().y < -0.7:
			return collision.get_collider()
	return null
