package family.brooker.belay.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import family.brooker.belay.R

/*
 * Belay's two climbing touches on the kid's screens, both decoration (no words for TalkBack): its
 * mark at the top of each screen, and a bare wall's three holds where a list has nothing yet.
 */

/**
 * Belay's mark, the rope B on its teal tile: the launcher icon's two layers
 * (res/drawable/ic_launcher_*.xml, which docs/brand/make-mark.cjs draws), each 108 units across
 * with the middle 72 showing, on a tile with a quarter's rounding, as the parent pages draw it.
 */
@Composable
internal fun BelayMark(size: Dp, modifier: Modifier = Modifier) {
    val layer = size * (108f / 72f)
    Box(modifier.size(size).clip(RoundedCornerShape(percent = 25)), contentAlignment = Alignment.Center) {
        Image(painterResource(R.drawable.ic_launcher_background), contentDescription = null, modifier = Modifier.requiredSize(layer))
        Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, modifier = Modifier.requiredSize(layer))
    }
}

/** Nothing here yet: three holds on a bare wall (res/drawable/art_holds.xml, the parent pages' empty cards), then [text]. */
@Composable
internal fun EmptyState(text: String) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Image(painterResource(R.drawable.art_holds), contentDescription = null)
        Text(text, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
    }
}
