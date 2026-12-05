package family.brooker.belay.ui

import android.animation.ValueAnimator
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/*
 * Belay's look on the kid's phone, the same as the parent's pages: the tokens of
 * server/src/static/brand.css (warm chalk and teal, light and dark), mapped onto Material 3's
 * roles so every Material component picks them up; the system font, heavier for headings; 24 dp
 * cards and pill buttons; and short, calm motion that stops when the phone's animations are off.
 * docs/design/kid-app.md has the mapping, what each card colour means, and every colour pair's
 * contrast (docs/design/kid-app-contrast.py reads the hex values below).
 */

/** Belay's colours: brand.css's tokens, and the few the kid app adds (the last four). */
@Immutable
class BelayColors(
    val dark: Boolean,
    /** The page: warm chalk, or deep ink in the dark. */
    val bg: Color,
    /** Cards, dialogs and fields. */
    val surface: Color,
    /** Wells, tracks and a parent's answer when it's no. */
    val sunken: Color,
    val raised: Color,
    /** Words, and the secondary and tertiary words (both at least 4.5:1 on every fill here). */
    val ink: Color,
    val ink2: Color,
    val ink3: Color,
    /** Hairlines between rows, and a card's edge: decoration only. */
    val line: Color,
    val edge: Color,
    /** Belay's teal: a primary button's fill, with onAccent on it; accentFg is teal for words. */
    val accent: Color,
    val onAccent: Color,
    val accentFg: Color,
    val accentSoft: Color,
    /** The rope's orange: Material's secondary role. */
    val rope: Color,
    val ropeFg: Color,
    val ropeStrong: Color,
    val onRope: Color,
    val sun: Color,
    /** Red for words (danger), and the fill of what's urgent (dangerStrong), with onDanger on it. */
    val danger: Color,
    val dangerStrong: Color,
    val onDanger: Color,
    /** Good news (and the call button's green), and needs-a-look amber, for words. */
    val ok: Color,
    val warn: Color,
    /** A field's edge on the page and on a white card (brand.css's; the kid app uses control). */
    val field: Color,
    val toast: Color,
    val onToast: Color,
    /** The pastel card fills: each means one thing on the kid's screens (Tint). */
    val sage: Color,
    val sky: Color,
    val peach: Color,
    val lilac: Color,
    val butter: Color,
    val rose: Color,
    /** A control's edge (a secondary button, a field, a dial pad key): at least 3:1 on every fill. */
    val control: Color,
    /** The edge of an urgent button: in the dark, a light red, since the fill alone is too close to the page. */
    val urgentEdge: Color,
    /** Words on the green of Call and Answer. */
    val onOk: Color,
    /** The outline of Belay's drawings (art.css's --art-line; ink-3 in the dark, as on the parent pages). */
    val artLine: Color,
)

internal val LightColors = BelayColors(
    dark = false,
    bg = Color(0xFFF7F1E6),
    surface = Color(0xFFFFFFFF),
    sunken = Color(0xFFEFE7D8),
    raised = Color(0xFFFFFAF2),
    ink = Color(0xFF1F2532),
    ink2 = Color(0xFF4F5665),
    ink3 = Color(0xFF666B75),
    line = Color(0xFF1F2532).copy(alpha = 0.12f),
    edge = Color(0xFF1F2532).copy(alpha = 0.06f),
    accent = Color(0xFF1F6F5C),
    onAccent = Color(0xFFFFFFFF),
    accentFg = Color(0xFF17614F),
    accentSoft = Color(0xFFDCEFE7),
    rope = Color(0xFFF05A28),
    ropeFg = Color(0xFFB1400F),
    ropeStrong = Color(0xFFC8410F),
    onRope = Color(0xFFFFFFFF),
    sun = Color(0xFFFFC93C),
    danger = Color(0xFFB3261E),
    dangerStrong = Color(0xFFB3261E),
    onDanger = Color(0xFFFFFFFF),
    ok = Color(0xFF1A6B3C),
    warn = Color(0xFF955200),
    field = Color(0xFF857F72),
    toast = Color(0xFF1F2532),
    onToast = Color(0xFFF7F1E6),
    sage = Color(0xFFDFE9D3),
    sky = Color(0xFFD8E7F3),
    peach = Color(0xFFF8DCC8),
    lilac = Color(0xFFE6DDF1),
    butter = Color(0xFFF7EBC2),
    rose = Color(0xFFF6D7DD),
    control = Color(0xFF666B75),
    urgentEdge = Color(0xFFB3261E),
    onOk = Color(0xFFFFFFFF),
    artLine = Color(0xFF23202B),
)

internal val DarkColors = BelayColors(
    dark = true,
    bg = Color(0xFF131722),
    surface = Color(0xFF1B2130),
    sunken = Color(0xFF242B3B),
    raised = Color(0xFF2C3446),
    ink = Color(0xFFF3ECE0),
    ink2 = Color(0xFFC0BAAE),
    ink3 = Color(0xFFA19C92),
    line = Color(0xFFF3ECE0).copy(alpha = 0.10f),
    edge = Color(0xFFF3ECE0).copy(alpha = 0.08f),
    accent = Color(0xFF7FD1B6),
    onAccent = Color(0xFF0C2A21),
    accentFg = Color(0xFF8FDCC2),
    accentSoft = Color(0xFF1C3A33),
    rope = Color(0xFFFF7A45),
    ropeFg = Color(0xFFFFA47E),
    ropeStrong = Color(0xFFFF8A57),
    onRope = Color(0xFF1F2532),
    sun = Color(0xFFFFD45E),
    danger = Color(0xFFFF9B8F),
    dangerStrong = Color(0xFFC0352C),
    onDanger = Color(0xFFFFFFFF),
    ok = Color(0xFF6FD39A),
    warn = Color(0xFFF0B45C),
    field = Color(0xFF7D7A74),
    toast = Color(0xFF2C3446),
    onToast = Color(0xFFF3ECE0),
    sage = Color(0xFF233328),
    sky = Color(0xFF1D2F40),
    peach = Color(0xFF3A2A21),
    lilac = Color(0xFF2C2640),
    butter = Color(0xFF36301D),
    rose = Color(0xFF3A2530),
    control = Color(0xFFA19C92),
    urgentEdge = Color(0xFFFF9B8F),
    onOk = Color(0xFF0C2A21),
    artLine = Color(0xFFA19C92),
)

/**
 * Material 3's roles from Belay's colours. Cards, dialogs and sheets are the brand's surface (white,
 * or ink-blue in the dark) on the page's chalk; no tonal tint; outlines are [BelayColors.control].
 * The "fixed" roles don't change with the theme, so they come from the light colours (and the
 * dark accents for their dim variants).
 */
private fun scheme(c: BelayColors): ColorScheme = ColorScheme(
    primary = c.accent,
    onPrimary = c.onAccent,
    primaryContainer = c.accentSoft,
    onPrimaryContainer = c.accentFg,
    inversePrimary = if (c.dark) LightColors.accent else DarkColors.accent,
    secondary = c.ropeStrong,
    onSecondary = c.onRope,
    secondaryContainer = c.peach,
    onSecondaryContainer = c.ink,
    tertiary = c.warn,
    onTertiary = if (c.dark) c.bg else c.surface,
    tertiaryContainer = c.butter,
    onTertiaryContainer = c.ink,
    background = c.bg,
    onBackground = c.ink,
    surface = c.bg,
    onSurface = c.ink,
    surfaceVariant = c.sunken,
    onSurfaceVariant = c.ink2,
    surfaceTint = Color.Transparent,
    inverseSurface = c.toast,
    inverseOnSurface = c.onToast,
    error = c.danger,
    onError = if (c.dark) c.bg else c.onDanger,
    errorContainer = c.rose,
    onErrorContainer = c.ink,
    outline = c.control,
    outlineVariant = c.line,
    scrim = Color(0xFF0F121A),
    surfaceBright = c.raised,
    surfaceDim = if (c.dark) c.bg else c.sunken,
    surfaceContainer = c.surface,
    surfaceContainerHigh = c.surface,
    surfaceContainerHighest = c.sunken,
    surfaceContainerLow = c.surface,
    surfaceContainerLowest = if (c.dark) c.bg else c.surface,
    primaryFixed = LightColors.accentSoft,
    primaryFixedDim = DarkColors.accent,
    onPrimaryFixed = DarkColors.onAccent,
    onPrimaryFixedVariant = LightColors.accentFg,
    secondaryFixed = LightColors.peach,
    secondaryFixedDim = DarkColors.ropeFg,
    onSecondaryFixed = LightColors.ink,
    onSecondaryFixedVariant = LightColors.ropeFg,
    tertiaryFixed = LightColors.butter,
    tertiaryFixedDim = DarkColors.warn,
    onTertiaryFixed = LightColors.ink,
    onTertiaryFixedVariant = LightColors.warn,
)

/**
 * The system font (no bundled or downloaded fonts), a little larger than Material's for reading,
 * with headings and titles heavier (800, as brand.css's) and buttons semibold. Every size is in sp,
 * so it grows with the phone's font size.
 */
private val BelayTypography: Typography = Typography().let { m ->
    val heavy = FontWeight.ExtraBold
    m.copy(
        displaySmall = m.displaySmall.copy(fontSize = 36.sp, lineHeight = 42.sp, fontWeight = heavy, letterSpacing = (-0.5).sp),
        headlineLarge = m.headlineLarge.copy(fontSize = 32.sp, lineHeight = 38.sp, fontWeight = heavy, letterSpacing = (-0.5).sp),
        headlineMedium = m.headlineMedium.copy(fontSize = 28.sp, lineHeight = 34.sp, fontWeight = heavy, letterSpacing = (-0.4).sp),
        headlineSmall = m.headlineSmall.copy(fontSize = 24.sp, lineHeight = 30.sp, fontWeight = heavy, letterSpacing = (-0.3).sp),
        titleLarge = m.titleLarge.copy(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = heavy, letterSpacing = (-0.1).sp),
        titleMedium = m.titleMedium.copy(fontSize = 17.sp, lineHeight = 24.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.sp),
        titleSmall = m.titleSmall.copy(fontSize = 15.sp, lineHeight = 21.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.sp),
        bodyLarge = m.bodyLarge.copy(fontSize = 17.sp, lineHeight = 25.sp, letterSpacing = 0.1.sp),
        bodyMedium = m.bodyMedium.copy(fontSize = 15.sp, lineHeight = 22.sp, letterSpacing = 0.1.sp),
        bodySmall = m.bodySmall.copy(fontSize = 13.sp, lineHeight = 19.sp, letterSpacing = 0.2.sp),
        labelLarge = m.labelLarge.copy(fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.1.sp),
        labelMedium = m.labelMedium.copy(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.3.sp),
        labelSmall = m.labelSmall.copy(fontSize = 11.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.4.sp),
    )
}

/** brand.css's radii: 12 dp fields and chips, 16 dp wells, 24 dp cards, 32 dp dialogs. Buttons stay Material's pills. */
private val BelayShapes = Shapes(
    extraSmall = RoundedCornerShape(12.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp),
    extraLarge = RoundedCornerShape(32.dp),
)

/**
 * Motion, only where it helps: a card arriving or leaving, the screens' cross-fade, a "Sent" line, a
 * card changing colour. brand.css's durations (140, 220 and 360 ms), its ease-out, and its spring
 * (stiffness 320, damping 30: a damping ratio of 0.84, which settles without bouncing). [on] is
 * false when the phone's animations are off (Settings' "Remove animations", or an animator duration
 * scale of 0): then every spec snaps, so nothing moves. Compose also scales its animations by that
 * setting; this makes "nothing moves" hold without relying on it.
 */
@Immutable
class Motion(val on: Boolean) {
    fun <T> quick(): FiniteAnimationSpec<T> = if (on) tween(FAST_MS, easing = EaseOut) else snap()

    fun <T> fade(): FiniteAnimationSpec<T> = if (on) tween(DURATION_MS, easing = EaseOut) else snap()

    fun <T> slow(): FiniteAnimationSpec<T> = if (on) tween(SLOW_MS, easing = EaseOut) else snap()

    fun <T> settle(): FiniteAnimationSpec<T> = if (on) spring(dampingRatio = SPRING_DAMPING, stiffness = SPRING_STIFFNESS) else snap()

    private companion object {
        const val FAST_MS = 140
        const val DURATION_MS = 220
        const val SLOW_MS = 360
        const val SPRING_DAMPING = 0.84f
        const val SPRING_STIFFNESS = 320f
        val EaseOut = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
    }
}

private val LocalBelayColors = staticCompositionLocalOf { LightColors }
private val LocalMotion = staticCompositionLocalOf { Motion(on = true) }

/** Belay's own colours and motion, next to MaterialTheme's. */
object BelayTheme {
    val colors: BelayColors
        @Composable @ReadOnlyComposable
        get() = LocalBelayColors.current

    val motion: Motion
        @Composable @ReadOnlyComposable
        get() = LocalMotion.current
}

/** Belay's colours, light or dark as the phone is (minSdk 31; the phone's wallpaper colours aren't used). */
@Composable
fun BelayTheme(content: @Composable () -> Unit) {
    val colors = if (isSystemInDarkTheme()) DarkColors else LightColors
    val scheme = remember(colors) { scheme(colors) }
    val motion = remember { Motion(on = ValueAnimator.areAnimatorsEnabled()) }
    CompositionLocalProvider(LocalBelayColors provides colors, LocalMotion provides motion) {
        MaterialTheme(colorScheme = scheme, typography = BelayTypography, shapes = BelayShapes, content = content)
    }
}
