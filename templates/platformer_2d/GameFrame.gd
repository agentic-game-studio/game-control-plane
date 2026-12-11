extends RefCounted

# The display and PNG writer both consume this RGBA frame, including in headless mode.
const SIZE := Vector2i(640, 360)
var image := Image.create_empty(SIZE.x, SIZE.y, false, Image.FORMAT_RGBA8)
var background: Image
var sheet: Image
var enemy_sheet: Image
var tile: Image
var palette: Color

func asset(url: String) -> Image:
	var out := Image.new()
	if FileAccess.file_exists(url):
		var err := out.load_png_from_buffer(FileAccess.get_file_as_bytes(url))
		if err == OK:
			out.convert(Image.FORMAT_RGBA8)
			return out
	# Web exports can remap an imported PNG into a texture.
	if ResourceLoader.exists(url):
		var texture := load(url) as Texture2D
		if texture:
			out = texture.get_image()
			out.convert(Image.FORMAT_RGBA8)
			return out
	return null

func configure(spec: Dictionary) -> bool:
	background = asset(spec.assets.backgroundUrl)
	tile = asset(spec.assets.tilesetUrl)
	sheet = asset(spec.assets.playerSprite.url)
	enemy_sheet = asset(spec.assets.enemySprite.url)
	palette = {"space": Color("#95eadc"), "cyberpunk": Color("#ff83b4"), "dungeon": Color("#f3be74"), "brand_custom": Color("#8fafe7")}.get(spec.theme, Color.WHITE)
	if spec.has("branding"):
		palette = Color(spec.branding.primaryColorHex)
	return background != null and tile != null and sheet != null and enemy_sheet != null

func bar(rect: Rect2i, color: Color) -> void:
	var clipped := rect.intersection(Rect2i(Vector2i.ZERO, SIZE))
	if clipped.has_area():
		image.fill_rect(clipped, color)

func draw_level(spec: Dictionary, level, eye: Vector2i, elapsed: float) -> void:
	var screen := Rect2i(Vector2i.ZERO, SIZE)
	for platform in level.platforms:
		var rect := Rect2i(Vector2i(platform.x, platform.y) - eye, Vector2i(platform.width, platform.height))
		var visible := rect.intersection(screen)
		if visible.has_area():
			bar(visible, Color("#263f4c"))
			for x in range(maxi(rect.position.x, -15), mini(rect.end.x, SIZE.x), 16):
				image.blit_rect(tile, Rect2i(0, 0, mini(16, rect.end.x - x), mini(16, rect.size.y)), Vector2i(x, rect.position.y))
			if platform.type == "hazard":
				for x in range(visible.position.x, visible.end.x, 9):
					bar(Rect2i(x, rect.position.y-3, 5, 5), Color("#ff7775"))
			elif platform.type == "moving":
				bar(Rect2i(rect.position.x, rect.position.y+8, rect.size.x, 3), palette)
	for item in level.collectibles:
		var coin := Vector2i(item.x, item.y) - eye
		bar(Rect2i(coin.x-4, coin.y-5, 8, 10), Color("#f5c869"))
		bar(Rect2i(coin.x-1, coin.y-3, 2, 5), Color("#fff4b2"))
	var enemy_sprite: Dictionary = spec.assets.enemySprite
	var enemy_size := Vector2i(enemy_sprite.frameWidth, enemy_sprite.frameHeight)
	var enemy_frames: Array = enemy_sprite.animations.run
	var enemy_index := int(enemy_frames[0]) + int(elapsed * 8) % (int(enemy_frames[1]) - int(enemy_frames[0]) + 1)
	for enemy in level.enemies:
		image.blend_rect(enemy_sheet, Rect2i(enemy_index * enemy_size.x, 0, enemy_size.x, enemy_size.y), Vector2i(enemy.position) - enemy_size / 2 - eye)

func render(spec: Dictionary, level, player, elapsed: float, goal: Vector2, won: bool, previous_level = null, next_level = null, camera_position: Vector2 = Vector2.INF) -> void:
	var eye := Vector2i(player.position if camera_position == Vector2.INF else camera_position) - Vector2i(215, 210)
	eye.y = clampi(eye.y, 0, maxi(0, int(spec.level.heightPx) - SIZE.y))
	if next_level == null:
		eye.x = clampi(eye.x, 0, maxi(0, int(spec.level.widthPx) - SIZE.x))
	elif previous_level == null:
		eye.x = maxi(0, eye.x)
	image.blit_rect(background, Rect2i(Vector2i.ZERO, SIZE), Vector2i.ZERO)
	if previous_level != null and eye.x < 0:
		draw_level(spec, previous_level, eye - Vector2i(previous_level.position), elapsed)
	draw_level(spec, level, eye, elapsed)
	if next_level != null and eye.x + SIZE.x > spec.level.widthPx:
		draw_level(spec, next_level, eye - Vector2i(next_level.position), elapsed)
	if next_level == null:
		var flag := Vector2i(goal) - eye
		bar(Rect2i(flag.x, flag.y-30, 3, 54), Color("#f1f4d0"))
		bar(Rect2i(flag.x+3, flag.y-30, 24, 16), palette)
	var sprite: Dictionary = spec.assets.playerSprite
	var size := Vector2i(sprite.frameWidth, sprite.frameHeight)
	var animation := "jump" if not player.is_on_floor() else ("run" if absf(player.velocity.x) > 1 else "idle")
	var frames: Array = sprite.animations[animation]
	var index := int(frames[0]) + int(elapsed * 8) % (int(frames[1]) - int(frames[0]) + 1)
	image.blend_rect(sheet, Rect2i(Vector2i(index * size.x, 0), size), Vector2i(player.position) - size / 2 - eye)
	if next_level != null:
		return
	bar(Rect2i(16, 14, 120, 5), Color("#284756"))
	bar(Rect2i(16, 14, int(120 * clampf(player.position.x / maxf(1, goal.x), 0, 1)), 5), palette)
	if won:
		bar(Rect2i(0, 0, SIZE.x, 4), palette)
