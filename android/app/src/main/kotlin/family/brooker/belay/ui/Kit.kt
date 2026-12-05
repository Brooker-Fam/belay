package family.brooker.belay.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.FlowRowScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.exclude
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextFieldColors
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import family.brooker.belay.core.WireRequestStatus

/*
 * The pieces every kid screen is built from, on BelayTheme: cards (24 dp, with a pastel that means
 * something, Tint), pill buttons at least 54 dp tall, fields, the rows that open other screens,
 * wells for a parent's answer, and the screens' list with its insets and calm motion. Sizes are
 * minimums, never fixed heights, so the largest font and display sizes wrap rather than clip. Each
 * keeps Material's semantics (a Button is still a button), and drawings are decoration: no words
 * for TalkBack.
 */

/** A card's fill, and what it means on the kid's screens (docs/design/kid-app.md). */
internal enum class Tint {
    /** Most cards: white, or ink-blue in the dark. */
    PLAIN,

    /** Everything's normal; a parent said yes; Belay is set up. */
    SAGE,

    /** Screen time; a parent wants to talk. */
    SKY,

    /** The hand-over: this phone becoming the kid's. */
    PEACH,

    /** Paused: by a parent, a schedule or the day's screen time. */
    LILAC,

    /** Something to look at, or waiting for a parent. */
    BUTTER,

    /** Help and emergencies: I need help, the emergency card, 988's card. */
    ROSE,
}

internal fun BelayColors.fill(tint: Tint): Color = when (tint) {
    Tint.PLAIN -> surface
    Tint.SAGE -> sage
    Tint.SKY -> sky
    Tint.PEACH -> peach
    Tint.LILAC -> lilac
    Tint.BUTTER -> butter
    Tint.ROSE -> rose
}

private val CardPadding = PaddingValues(20.dp)
private val PillPadding = PaddingValues(horizontal = 24.dp, vertical = 12.dp)

/** For buttons that share a row three ways (the dialer's tabs, the call's switches), so a word fits. */
internal val TightPadding = PaddingValues(horizontal = 8.dp, vertical = 12.dp)
private val RowPadding = PaddingValues(start = 20.dp, top = 14.dp, end = 16.dp, bottom = 14.dp)

/** brand.css's 54 px buttons; the biggest (I need help, Answer, End call) are taller still. */
internal val ButtonHeight = 54.dp
internal val BigButtonHeight = 64.dp

/** The smallest thing to tap. */
internal val TapHeight = 48.dp

/** A card in [fill]: 24 dp corners, a hairline edge, and on the light page a soft shadow under white ones. */
@Composable
internal fun CardSurface(
    fill: Color,
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = CardPadding,
    gap: Dp = 12.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    val c = BelayTheme.colors
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.large,
        color = fill,
        contentColor = c.ink,
        border = BorderStroke(1.dp, c.edge),
        shadowElevation = if (fill == c.surface && !c.dark) 1.dp else 0.dp,
    ) {
        Column(Modifier.padding(contentPadding), verticalArrangement = Arrangement.spacedBy(gap), content = content)
    }
}

@Composable
internal fun BelayCard(modifier: Modifier = Modifier, tint: Tint = Tint.PLAIN, content: @Composable ColumnScope.() -> Unit) =
    CardSurface(BelayTheme.colors.fill(tint), modifier, content = content)

/** A card with its title. */
@Composable
internal fun KidCard(title: String, tint: Tint = Tint.PLAIN, content: @Composable ColumnScope.() -> Unit) {
    BelayCard(tint = tint) {
        CardTitle(title)
        content()
    }
}

@Composable
internal fun CardTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleLarge)
}

/** Secondary words: when, where from, what a button does. */
@Composable
internal fun Note(text: String, modifier: Modifier = Modifier, textAlign: TextAlign? = null) {
    Text(text, modifier, style = MaterialTheme.typography.bodySmall, color = BelayTheme.colors.ink2, textAlign = textAlign)
}

/** A package name, as Android knows the app: small and monospaced. */
@Composable
internal fun Code(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = BelayTheme.colors.ink2, fontFamily = FontFamily.Monospace)
}

/** A hairline between the rows of a card. */
@Composable
internal fun Hairline(modifier: Modifier = Modifier) {
    HorizontalDivider(modifier, thickness = 1.dp, color = BelayTheme.colors.line)
}

@Composable
private fun ButtonText(text: String, style: TextStyle = MaterialTheme.typography.labelLarge) {
    Text(text, style = style, textAlign = TextAlign.Center)
}

/** The main thing to do on a card: Belay's teal. */
@Composable
internal fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    contentPadding: PaddingValues = PillPadding,
) {
    val c = BelayTheme.colors
    Button(
        onClick = onClick,
        modifier = modifier.heightIn(min = ButtonHeight),
        enabled = enabled,
        colors = ButtonDefaults.buttonColors(containerColor = c.accent, contentColor = c.onAccent),
        contentPadding = contentPadding,
    ) { ButtonText(text) }
}

/** Another thing to do: white with an edge at 3:1. */
@Composable
internal fun SecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    contentPadding: PaddingValues = PillPadding,
    style: TextStyle = MaterialTheme.typography.labelLarge,
) {
    val c = BelayTheme.colors
    OutlinedButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = ButtonHeight),
        enabled = enabled,
        colors = ButtonDefaults.outlinedButtonColors(containerColor = c.surface, contentColor = c.ink),
        border = BorderStroke(1.5.dp, if (enabled) c.control else c.line),
        contentPadding = contentPadding,
    ) { ButtonText(text, style) }
}

/** Words to tap, in teal: Back, Change what I wrote, Ask about it. */
@Composable
internal fun QuietButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    TextButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = TapHeight),
        colors = ButtonDefaults.textButtonColors(contentColor = BelayTheme.colors.accentFg),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
    ) { ButtonText(text) }
}

/**
 * What's urgent: I need help, Call 911, Decline and End call. A red fill with white words; in the
 * dark, with a light red edge, since the fill alone is too close to the page.
 */
@Composable
internal fun UrgentButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, big: Boolean = false) {
    val c = BelayTheme.colors
    Button(
        onClick = onClick,
        modifier = modifier.heightIn(min = if (big) BigButtonHeight else ButtonHeight),
        colors = ButtonDefaults.buttonColors(containerColor = c.dangerStrong, contentColor = c.onDanger),
        border = BorderStroke(2.dp, c.urgentEdge),
        contentPadding = PillPadding,
    ) { ButtonText(text, if (big) MaterialTheme.typography.titleLarge else MaterialTheme.typography.labelLarge) }
}

/** The urgent button's quieter partner (Text 911, Text 988): red words and a red edge on white. */
@Composable
internal fun SoftUrgentButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = BelayTheme.colors
    OutlinedButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = ButtonHeight),
        colors = ButtonDefaults.outlinedButtonColors(containerColor = c.surface, contentColor = c.danger),
        border = BorderStroke(2.dp, c.danger),
        contentPadding = PillPadding,
    ) { ButtonText(text) }
}

/** Call and Answer: green, from the brand's good-news colour, light or dark. */
@Composable
internal fun CallGreenButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, big: Boolean = false) {
    val c = BelayTheme.colors
    Button(
        onClick = onClick,
        modifier = modifier.heightIn(min = if (big) BigButtonHeight else ButtonHeight),
        enabled = enabled,
        colors = ButtonDefaults.buttonColors(containerColor = c.ok, contentColor = c.onOk),
        contentPadding = PillPadding,
    ) { ButtonText(text, if (big) MaterialTheme.typography.titleLarge else MaterialTheme.typography.labelLarge) }
}

/** A field on white, its edge at 3:1 on any card, teal while typing. */
@Composable
internal fun fieldColors(): TextFieldColors {
    val c = BelayTheme.colors
    return OutlinedTextFieldDefaults.colors(
        focusedContainerColor = c.surface,
        unfocusedContainerColor = c.surface,
        disabledContainerColor = c.surface,
        focusedBorderColor = c.accent,
        unfocusedBorderColor = c.control,
        focusedLabelColor = c.accentFg,
        unfocusedLabelColor = c.ink2,
        cursorColor = c.accent,
    )
}

/** Buttons side by side, and on the next line when they don't fit (large text, a long name). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Buttons(modifier: Modifier = Modifier, content: @Composable FlowRowScope.() -> Unit) {
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
}

/** For a row of [QuietButton]s on a card: their words line up with the card's other words, and each whole button stays tappable. */
internal val QuietEdge = Modifier.offset(x = (-12).dp)

/** A row that opens another of Belay's screens, on its own: its name, and a chevron. */
@Composable
internal fun NavRow(title: String, onClick: () -> Unit) {
    val c = BelayTheme.colors
    Button(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().heightIn(min = 60.dp),
        shape = MaterialTheme.shapes.large,
        colors = ButtonDefaults.buttonColors(containerColor = c.surface, contentColor = c.ink),
        border = BorderStroke(1.dp, c.edge),
        contentPadding = RowPadding,
    ) { NavRowContent(title) }
}

/** Rows that open Belay's other screens, in one card, with a hairline between them. */
@Composable
internal fun NavList(rows: List<Pair<String, () -> Unit>>) {
    val c = BelayTheme.colors
    CardSurface(c.surface, contentPadding = PaddingValues(0.dp), gap = 0.dp) {
        rows.forEachIndexed { i, (title, onClick) ->
            if (i > 0) Hairline(Modifier.padding(horizontal = 20.dp))
            Button(
                onClick = onClick,
                modifier = Modifier.fillMaxWidth().heightIn(min = 60.dp),
                shape = RectangleShape,
                colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, contentColor = c.ink),
                contentPadding = RowPadding,
            ) { NavRowContent(title) }
        }
    }
}

@Composable
private fun RowScope.NavRowContent(title: String) {
    Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
    Icon(Chevron, contentDescription = null, tint = BelayTheme.colors.ink3, modifier = Modifier.padding(start = 12.dp).size(22.dp))
}

/** A box inside a card, in [fill]: a parent's answer, or where a request stands. */
@Composable
internal fun Well(fill: Color, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Surface(modifier.fillMaxWidth(), shape = MaterialTheme.shapes.medium, color = fill, contentColor = BelayTheme.colors.ink) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp), content = content)
    }
}

/** One line in a well. */
@Composable
internal fun StatusWell(text: String, fill: Color) {
    Well(fill) { Text(text, style = MaterialTheme.typography.bodyMedium) }
}

/** The well a parent's answer sits in: sage for yes, sky to talk, plain grey for no (never alarming), butter while it waits. */
internal fun BelayColors.answer(status: WireRequestStatus): Color = when (status) {
    WireRequestStatus.APPROVED -> sage
    WireRequestStatus.TALK -> sky
    WireRequestStatus.DECLINED -> sunken
    WireRequestStatus.PENDING -> butter
}

/** Words that say something was done ("Sent. …"), after a green tick. */
@Composable
internal fun Confirm(text: String, style: TextStyle = MaterialTheme.typography.bodyMedium) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(Tick, contentDescription = null, tint = BelayTheme.colors.ok, modifier = Modifier.padding(top = 1.dp).size(20.dp))
        Text(text, style = style)
    }
}

/** Shows [content] with a short fade and unfold, and hides it the same way; at once when the phone's animations are off. */
@Composable
internal fun Appear(visible: Boolean, content: @Composable () -> Unit) {
    val motion = BelayTheme.motion
    AnimatedVisibility(
        visible = visible,
        enter = if (motion.on) fadeIn(motion.fade()) + expandVertically(motion.settle()) else EnterTransition.None,
        exit = if (motion.on) fadeOut(motion.quick()) + shrinkVertically(motion.settle()) else ExitTransition.None,
    ) { content() }
}

/**
 * A screen's cards, scrolling under the navigation bar: the status bar and the sides keep clear of
 * the screen's edges and cutouts, and the list ends above the keyboard while it's up, so a field
 * being typed in stays in view.
 */
@Composable
internal fun BelayList(state: LazyListState, content: LazyListScope.() -> Unit) {
    val below = WindowInsets.navigationBars.exclude(WindowInsets.ime).asPaddingValues().calculateBottomPadding()
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
            .imePadding(),
        state = state,
        contentPadding = PaddingValues(start = 20.dp, top = 8.dp, end = 20.dp, bottom = 32.dp + below),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        content = content,
    )
}

/**
 * A screen that isn't a list (connecting to a server, recovery): on the page's colour, clear of the
 * bars, the cutouts and the keyboard, and scrolling when it's taller than the screen.
 */
@Composable
internal fun BelayPage(content: @Composable ColumnScope.() -> Unit) {
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.safeDrawing)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            content = content,
        )
    }
}

/** A [BelayPage]'s name, beside Belay's mark. */
@Composable
internal fun MarkedTitle(text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        BelayMark(40.dp)
        Text(text, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
    }
}

/** A card in a [BelayList], under [key]: it fades in when it arrives, fades out when it goes, and the cards below glide. */
internal fun LazyListScope.card(key: String, content: @Composable () -> Unit) {
    item(key = key) {
        val motion = BelayTheme.motion
        val moves = if (motion.on) Modifier.animateItem(fadeInSpec = motion.fade(), placementSpec = motion.settle(), fadeOutSpec = motion.quick()) else Modifier
        Box(moves) { content() }
    }
}

/** A chevron, for a row that opens another screen. */
internal val Chevron: ImageVector by lazy {
    ImageVector.Builder("Chevron", 24.dp, 24.dp, 24f, 24f).apply {
        path(stroke = SolidColor(Color.Black), strokeLineWidth = 2.4f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
            moveTo(9.5f, 5.5f)
            lineTo(16f, 12f)
            lineTo(9.5f, 18.5f)
        }
    }.build()
}

/** A tick, for something done or chosen. */
internal val Tick: ImageVector by lazy {
    ImageVector.Builder("Tick", 24.dp, 24.dp, 24f, 24f).apply {
        path(stroke = SolidColor(Color.Black), strokeLineWidth = 2.6f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
            moveTo(5f, 12.5f)
            lineTo(10f, 17.5f)
            lineTo(19f, 7f)
        }
    }.build()
}
