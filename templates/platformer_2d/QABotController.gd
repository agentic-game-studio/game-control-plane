extends RefCounted

var launch: Dictionary = {}
var destination: Dictionary = {}
var floor_id := ""
var refresh_at := 0.0

func flight_time(a: Dictionary, b: Dictionary, physics: Dictionary) -> float:
	var rise := float(a.y) - float(b.y)
	var discriminant := pow(float(physics.jumpVelocity), 2) - 2.0 * float(physics.gravity) * rise
	if discriminant < 0:
		return -1
	return (-float(physics.jumpVelocity) + sqrt(discriminant)) / float(physics.gravity)

func can_jump(a: Dictionary, b: Dictionary, physics: Dictionary) -> bool:
	var flight := flight_time(a, b, physics)
	if flight < 0:
		return false
	var gap := maxf(float(b.x) - float(a.x + a.width), float(a.x) - float(b.x + b.width))
	return gap <= flight * float(physics.playerSpeed) - 8

# Breadth-first search finds the first hop to the goal platform, including alternate routes.
func next_platform(current: Dictionary, platforms: Array, goal: Vector2, physics: Dictionary) -> Dictionary:
	var queue: Array = [current]
	var first_hop := {current.id: {}}
	var closest := current
	for p in queue:
		if goal.x >= p.x and goal.x <= p.x + p.width and goal.y <= p.y and p.y - goal.y <= physics.maxJumpHeightPx + 64:
			return first_hop[p.id]
		if absf(goal.x - p.x - p.width / 2.0) < absf(goal.x - closest.x - closest.width / 2.0):
			closest = p
		for neighbor in platforms:
			if neighbor.type == "hazard" or first_hop.has(neighbor.id):
				continue
			if can_jump(p, neighbor, physics):
				first_hop[neighbor.id] = neighbor if p.id == current.id else first_hop[p.id]
				queue.append(neighbor)
	if closest.id != current.id:
		return first_hop[closest.id]
	# Exercise the boundary in the engine even if the graph predicts a gap.
	var best: Dictionary = {}
	var best_gap := INF
	var heading := signf(goal.x - float(current.x + current.width / 2.0))
	for p in platforms:
		var distance := heading * (float(p.x + p.width / 2.0) - float(current.x + current.width / 2.0))
		if distance > 0 and p.type != "hazard" and distance < best_gap:
			best_gap = distance
			best = p
	return best

func controls(player, physics: Dictionary, level, goal: Vector2, elapsed: float, next_level = null) -> Vector2:
	var floor_object: Object = player.floor_body()
	if player.is_on_floor() and floor_object and floor_object.has_meta("platform"):
		if next_level != null and floor_object.get_parent() != level:
			return Vector2.RIGHT
		var current: Dictionary = floor_object.get_meta("platform")
		launch = {}
		if floor_id != current.id or (not level.moving.is_empty() and elapsed >= refresh_at):
			destination = next_platform(current, level.platforms, goal, physics)
			# After the final ledge, plan the jump into the following copy of the course.
			if next_level != null and destination.is_empty():
				for platform in next_level.platforms:
					if platform.type != "hazard" and (destination.is_empty() or platform.x + next_level.position.x < destination.x):
						destination = platform.duplicate()
						destination.x += next_level.position.x
			floor_id = current.id
			refresh_at = elapsed + 0.25
		var heading := signf(goal.x - player.position.x)
		for enemy in level.enemies:
			var ahead: float = heading * (enemy.position.x - player.position.x)
			if ahead > 0 and ahead < 65 and absf(enemy.position.y - player.position.y) < 48:
				return Vector2(heading, 1)
		if destination.is_empty():
			var jump_for_goal: bool = absf(goal.x - player.position.x) < 12 and goal.y < player.position.y + player.bounds.position.y
			return Vector2(heading, float(jump_for_goal))
		var direction := signf(float(destination.x + destination.width / 2.0) - player.position.x)
		var edge := float(current.x + current.width) if direction > 0 else float(current.x)
		var launch_x := edge - direction * 9.0
		if next_level != null and direction > 0:
			# Auto-run cannot slow down in mid-air. On narrow ledges aim to land near the middle.
			var flight := flight_time(current, destination, physics)
			if flight >= 0:
				launch_x = minf(launch_x, float(destination.x + destination.width / 2.0) - flight * float(physics.playerSpeed))
		var jump: bool = direction * (launch_x - player.position.x) <= 0
		if next_level != null and direction > 0 and destination.x <= edge and destination.y == current.y:
			jump = false
		if jump:
			launch = current
		return Vector2(direction, float(jump))
	if destination.is_empty():
		return Vector2(signf(goal.x - player.position.x), 0)
	var center := float(destination.x + destination.width / 2.0)
	return Vector2(signf(center - player.position.x), 0)
