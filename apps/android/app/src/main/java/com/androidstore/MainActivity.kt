package com.androidstore

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val Ink = Color(0xFF080B16)
private val Surface = Color(0xFF11172A)
private val Muted = Color(0xFF8993AE)
private val Electric = Color(0xFF9A8CFF)
private val Cyan = Color(0xFF65D8E8)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { AndroidStoreApp() }
    }
}

@Composable
fun AndroidStoreApp() {
    val colors = darkColorScheme(
        background = Ink,
        surface = Surface,
        primary = Electric,
        secondary = Cyan,
        onBackground = Color(0xFFF5F6FF),
        onSurface = Color(0xFFF5F6FF),
        onSurfaceVariant = Muted
    )
    MaterialTheme(colorScheme = colors) {
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
            StoreHome()
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StoreHome() {
    var query by remember { mutableStateOf("") }
    var selectedTab by remember { mutableStateOf(0) }
    val categories = listOf("الكل", "أدوات", "ألعاب", "تصميم", "إنتاجية")
    val apps = listOf(
        AppCardData("Nebula VPN", "اتصال آمن بلا حدود", "N", listOf(Color(0xFF6C5CE7), Color(0xFFB26CFF))),
        AppCardData("Pixel Studio", "اصنع شيئاً استثنائياً", "P", listOf(Color(0xFFFF6A88), Color(0xFFFFB86B))),
        AppCardData("Focus Flow", "تركيزك. بإيقاعك.", "F", listOf(Color(0xFF1C9AB5), Color(0xFF6FE7C8)))
    )

    Scaffold(
        containerColor = Ink,
        bottomBar = {
            NavigationBar(
                modifier = Modifier.navigationBarsPadding(),
                containerColor = Color(0xFF0D1222),
                tonalElevation = 0.dp
            ) {
                listOf("الرئيسية" to "⌂", "التصنيفات" to "◈", "مكتبتي" to "♡", "حسابي" to "◉").forEachIndexed { index, item ->
                    NavigationBarItem(
                        selected = selectedTab == index,
                        onClick = { selectedTab = index },
                        icon = { Text(item.second, fontSize = 21.sp) },
                        label = { Text(item.first, fontSize = 11.sp) }
                    )
                }
            }
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 24.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp)
        ) {
            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column {
                        Text("مساء الخير،", color = Muted, fontSize = 14.sp)
                        Text("اكتشف شيئاً جديداً", fontSize = 27.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.5).sp)
                    }
                    Box(modifier = Modifier.size(46.dp).clip(CircleShape).background(Brush.linearGradient(listOf(Electric, Cyan))).padding(2.dp)) {
                        Box(modifier = Modifier.fillMaxSize().clip(CircleShape).background(Ink), contentAlignment = Alignment.Center) {
                            Text("AS", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
            item {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    shape = RoundedCornerShape(18.dp),
                    placeholder = { Text("ابحث عن تطبيق أو لعبة", color = Muted) },
                    leadingIcon = { Text("⌕", color = Electric, fontSize = 27.sp) }
                )
            }
            item { HeroCard() }
            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("مختارات لك", fontSize = 21.sp, fontWeight = FontWeight.Bold)
                    TextButton(onClick = {}) { Text("عرض الكل", color = Electric) }
                }
            }
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(14.dp), contentPadding = PaddingValues(end = 4.dp)) {
                    items(apps) { app -> AppCard(app) }
                }
            }
            item {
                Text("تصفح حسب اهتمامك", fontSize = 21.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(12.dp))
                Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    categories.forEachIndexed { index, category ->
                        FilterChip(selected = index == 0, onClick = {}, label = { Text(category) })
                    }
                }
            }
            item { SubscriptionBanner() }
        }
    }
}

@Composable
private fun HeroCard() {
    Box(
        modifier = Modifier.fillMaxWidth().height(228.dp).shadow(18.dp, RoundedCornerShape(30.dp)).clip(RoundedCornerShape(30.dp)).background(
            Brush.linearGradient(listOf(Color(0xFF2D2568), Color(0xFF151B3D), Color(0xFF102A3B)))
        ).padding(24.dp)
    ) {
        Box(modifier = Modifier.size(180.dp).align(Alignment.TopEnd).offsetGlow())
        Column(modifier = Modifier.align(Alignment.BottomStart)) {
            Surface(color = Color.White.copy(alpha = .12f), shape = RoundedCornerShape(50.dp)) { Text("تطبيق الأسبوع", modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp), color = Cyan, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
            Spacer(Modifier.height(12.dp))
            Text("حوّل هاتفك إلى\nمساحة إبداع", color = Color.White, fontSize = 26.sp, lineHeight = 31.sp, fontWeight = FontWeight.ExtraBold)
            Spacer(Modifier.height(12.dp))
            Button(onClick = {}, shape = RoundedCornerShape(14.dp), colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color(0xFF1D2151)), contentPadding = PaddingValues(horizontal = 18.dp, vertical = 0.dp)) { Text("اكتشف الآن", fontWeight = FontWeight.Bold) }
        }
    }
}

private fun Modifier.offsetGlow(): Modifier = this

@Composable
private fun AppCard(app: AppCardData) {
    Column(modifier = Modifier.width(154.dp)) {
        Box(modifier = Modifier.size(154.dp).clip(RoundedCornerShape(26.dp)).background(Brush.linearGradient(app.colors)).padding(16.dp)) {
            Box(modifier = Modifier.size(62.dp).align(Alignment.TopEnd).clip(CircleShape).background(Color.White.copy(alpha = .17f)))
            Text(app.letter, modifier = Modifier.align(Alignment.Center), color = Color.White, fontSize = 54.sp, fontWeight = FontWeight.ExtraBold)
            Surface(modifier = Modifier.align(Alignment.BottomStart), color = Color.Black.copy(alpha = .24f), shape = RoundedCornerShape(10.dp)) { Text("مميز", modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp), color = Color.White, fontSize = 10.sp) }
        }
        Spacer(Modifier.height(10.dp))
        Text(app.title, fontWeight = FontWeight.Bold, fontSize = 16.sp, maxLines = 1)
        Text(app.subtitle, color = Muted, fontSize = 12.sp, maxLines = 1)
    }
}

@Composable
private fun SubscriptionBanner() {
    Row(modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Color(0xFF151B30)).border(1.dp, Color(0xFF303B65), RoundedCornerShape(24.dp)).padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(modifier = Modifier.size(48.dp).clip(RoundedCornerShape(15.dp)).background(Brush.linearGradient(listOf(Electric, Color(0xFFE86DFF)))), contentAlignment = Alignment.Center) { Text("✦", color = Color.White, fontSize = 26.sp) }
        Spacer(Modifier.width(13.dp))
        Column(modifier = Modifier.weight(1f)) { Text("افتح التجربة الكاملة", fontWeight = FontWeight.Bold, fontSize = 15.sp); Text("فعّل اشتراكك وحمّل بلا حدود", color = Muted, fontSize = 12.sp) }
        Button(onClick = {}, shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp)) { Text("تفعيل", fontSize = 12.sp) }
    }
}

private data class AppCardData(val title: String, val subtitle: String, val letter: String, val colors: List<Color>)
