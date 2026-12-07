package com.androidstore

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items as lazyItems
import androidx.compose.ui.layout.ContentScale
import coil.compose.AsyncImage
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val Ink = Color(0xFF070A12)
private val Panel = Color(0xFF11182A)
private val Muted = Color(0xFF9AA6BF)
private val Electric = Color(0xFF9B8BFF)
private val Cyan = Color(0xFF75E0E8)
private val Gold = Color(0xFFFFD58A)
private val Line = Color(0xFF263450)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { AndroidStoreApp() }
    }
}

@Composable
fun AndroidStoreApp() {
    MaterialTheme(colorScheme = darkColorScheme(
        background = Ink, surface = Panel, primary = Electric, secondary = Cyan,
        onBackground = Color(0xFFF5F6FF), onSurface = Color(0xFFF5F6FF),
        onSurfaceVariant = Muted
    )) {
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) { StoreHome() }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StoreHome() {
    val context = LocalContext.current
    val api = remember { StoreApi(context) }
    val scope = rememberCoroutineScope()
    var baseUrl by remember { mutableStateOf(api.baseUrl) }
    var search by remember { mutableStateOf("") }
    var selectedCategory by remember { mutableStateOf("") }
    var apps by remember { mutableStateOf<List<StoreApp>>(emptyList()) }
    var selectedApp by remember { mutableStateOf<StoreApp?>(null) }
    var selectedTab by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
    var testingConnection by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var token by remember { mutableStateOf(api.token) }
    var subscription by remember { mutableStateOf<StoreSubscription?>(null) }
    var showAuth by remember { mutableStateOf(false) }
    var showRedeem by remember { mutableStateOf(false) }
    var registerMode by remember { mutableStateOf(false) }
    var displayName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var activationCode by remember { mutableStateOf("") }

    suspend fun refreshApps(term: String = search, category: String = selectedCategory) {
        if (api.baseUrl.isBlank()) { apps = emptyList(); return }
        loading = true
        try { apps = api.apps(term, category); message = "" }
        catch (e: Exception) { message = e.message ?: "تعذر الاتصال بالمتجر" }
        finally { loading = false }
    }
    suspend fun refreshSubscription() {
        if (api.token == null) { subscription = null; return }
        try { subscription = api.subscription() }
        catch (e: Exception) { message = e.message ?: "تعذر جلب الاشتراك" }
    }

    LaunchedEffect(api.baseUrl) { refreshApps("") }
    LaunchedEffect(search, selectedCategory, api.baseUrl) { delay(250); refreshApps(search, selectedCategory) }
    LaunchedEffect(token) { refreshSubscription() }

    fun startDownload(app: StoreApp) {
        if (api.token == null) { showAuth = true; message = "سجّل الدخول أولاً حتى تستطيع تنزيل التطبيقات."; return }
        scope.launch {
            try {
                api.download(app)
                message = "بدأ تنزيل " + app.name + ". ستجد الملف في مجلد التنزيلات."
            } catch (e: StoreApiException) {
                if (e.status == 402) { selectedApp = app; showRedeem = true }
                else message = e.message
            } catch (e: Exception) { message = e.message ?: "فشل التنزيل" }
        }
    }

    Scaffold(
        containerColor = Ink,
        bottomBar = {
            NavigationBar(modifier = Modifier.navigationBarsPadding().height(76.dp), containerColor = Color(0xFF0B1020), tonalElevation = 0.dp) {
                listOf("اكتشف" to "⌂", "حسابي" to "◉", "الإعدادات" to "⚙").forEachIndexed { index, item ->
                    NavigationBarItem(selected = selectedTab == index, onClick = { selectedTab = index; selectedApp = null },
                        colors = androidx.compose.material3.NavigationBarItemDefaults.colors(selectedIconColor = Electric, indicatorColor = Color(0xFF282447), unselectedIconColor = Muted, selectedTextColor = Color.White, unselectedTextColor = Muted),
                        icon = { Text(item.second, fontSize = 22.sp, fontWeight = FontWeight.Bold) }, label = { Text(item.first, fontSize = 10.sp, fontWeight = if (selectedTab == index) FontWeight.Bold else FontWeight.Medium) })
                }
            }
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 18.dp, bottom = 30.dp),
            verticalArrangement = Arrangement.spacedBy(15.dp)
        ) {
            item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column {
                        Text("ANDROID STORE", color = Cyan, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 2.sp)
                        Text(when { selectedApp != null -> "التفاصيل"; selectedTab == 1 -> "مكتبتك واشتراكك"; selectedTab == 2 -> "التفضيلات"; else -> "اكتشف الأفضل لك" },
                            fontSize = 25.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.5).sp)
                    }
                    Box(Modifier.size(46.dp).clip(RoundedCornerShape(16.dp)).background(Brush.linearGradient(listOf(Electric, Cyan))), contentAlignment = Alignment.Center) {
                        Text("AS", color = Ink, fontWeight = FontWeight.Black, fontSize = 13.sp)
                    }
                }
            }
            if (message.isNotBlank()) item {
                Surface(color = Color(0xFF18233C), shape = RoundedCornerShape(13.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(message, color = Color(0xFFDCE5FF), modifier = Modifier.padding(13.dp), fontSize = 12.sp)
                }
            }

            if (selectedTab == 2) {
                item {
                    PanelCard {
                        Text("رابط خادم المتجر", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        Text("رابط Android Store API الكامل مضبوط تلقائياً. لا تحذف المسار /functions/v1/android-store-api ولا تضف /api أو /health.", color = Muted, fontSize = 12.sp)
                        OutlinedTextField(value = baseUrl, onValueChange = { baseUrl = it }, modifier = Modifier.fillMaxWidth(), singleLine = true, label = { Text("https://oiqoylfqlmgubgxugvxb.supabase.co/functions/v1/android-store-api") })
                        Button(onClick = {
                            scope.launch {
                                testingConnection = true
                                try {
                                    val serverTime = api.testConnection(baseUrl)
                                    api.saveBaseUrl(baseUrl.trim().trimEnd('/'))
                                    message = "تم اختبار Android Store API بنجاح. وقت الخادم: " + serverTime
                                    refreshApps("")
                                } catch (e: Exception) {
                                    apps = emptyList()
                                    message = e.message ?: "فشل الاتصال. لم يتم حفظ الرابط."
                                } finally {
                                    testingConnection = false
                                }
                            }
                        }, enabled = !testingConnection, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(13.dp)) {
                            Text(if (testingConnection) "جارٍ اختبار الخادم…" else "اختبار الاتصال وحفظ الرابط")
                        }
                        Text("لن يتم حفظ الرابط إلا بعد نجاح فحص /health. إصدار التطبيق: 0.2.1", color = Muted, fontSize = 11.sp)
                    }
                }
                item {
                    PanelCard {
                        Text("الحساب", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        Text(if (token == null) "لم تسجّل الدخول بعد." else "أنت مسجّل الدخول إلى المتجر.", color = Muted, fontSize = 12.sp)
                        if (token == null) Button(onClick = { showAuth = true }, modifier = Modifier.fillMaxWidth()) { Text("تسجيل الدخول / إنشاء حساب") }
                        else Button(onClick = { api.saveToken(null); token = null; subscription = null; message = "تم تسجيل الخروج." }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF3A2639))) { Text("تسجيل الخروج") }
                    }
                }
            } else if (selectedTab == 1) {
                item {
                    PanelCard {
                        Text("حالة الاشتراك", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        if (token == null) {
                            Text("سجّل الدخول أولاً لعرض اشتراكك.", color = Muted, fontSize = 12.sp)
                            Button(onClick = { showAuth = true }, modifier = Modifier.fillMaxWidth()) { Text("تسجيل الدخول") }
                        } else if (subscription == null) {
                            Text("لا يوجد اشتراك فعال حالياً.", color = Muted, fontSize = 13.sp)
                            Button(onClick = { showRedeem = true }, modifier = Modifier.fillMaxWidth()) { Text("تفعيل كود الاشتراك") }
                        } else {
                            Text(subscription!!.plan, color = Cyan, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                            Text("الحالة: " + subscription!!.status, color = Muted, fontSize = 12.sp)
                            Text("ينتهي: " + subscription!!.endsAt, color = Muted, fontSize = 12.sp)
                            Button(onClick = { showRedeem = true }, modifier = Modifier.fillMaxWidth()) { Text("إضافة / تجديد اشتراك") }
                        }
                    }
                }
                item {
                    PanelCard {
                        Text("كيف يعمل الاشتراك؟", fontWeight = FontWeight.Bold)
                        Text("تصفح التطبيقات متاح للجميع. عند محاولة التنزيل يتحقق الخادم من اشتراكك. بعد تفعيل الكود لا تحتاج لإدخاله مرة أخرى ما دام الاشتراك سارياً.", color = Muted, fontSize = 12.sp)
                    }
                }
            } else if (selectedApp != null) {
                item {
                    val app = selectedApp!!
                    PanelCard {
                        Box(Modifier.fillMaxWidth().height(170.dp).clip(RoundedCornerShape(22.dp)).background(Brush.linearGradient(listOf(Color(0xFF322A69), Color(0xFF132E42), Color(0xFF10182B)))), contentAlignment = Alignment.Center) {
                            AppMark(app.name, Modifier.size(104.dp), app.iconUrl)
                        }
                        Text(app.name, fontSize = 25.sp, fontWeight = FontWeight.ExtraBold)
                        Text(app.developer, color = Cyan, fontSize = 12.sp)
                        Text(app.description, color = Muted, fontSize = 13.sp)
                        Text("الإصدار: " + (app.versionName ?: "غير متوفر"), color = Muted, fontSize = 12.sp)
                        Text("الحجم: " + formatSize(app.sizeBytes), color = Muted, fontSize = 12.sp)
                        Button(onClick = { startDownload(app) }, modifier = Modifier.fillMaxWidth(), enabled = app.versionId != null, shape = RoundedCornerShape(14.dp)) {
                            Text(if (app.versionId == null) "لا يوجد إصدار منشور" else "تنزيل التطبيق")
                        }
                        TextButton(onClick = { selectedApp = null }) { Text("العودة إلى المتجر") }
                    }
                }
            } else {
                item {
                    StoreHero(apps.firstOrNull { it.featured } ?: apps.firstOrNull(), onExplore = { selectedCategory = "mod-apps" }, onOpen = { selectedApp = it })
                }
                item {
                    OutlinedTextField(value = search, onValueChange = { search = it }, modifier = Modifier.fillMaxWidth(), singleLine = true,
                        shape = RoundedCornerShape(16.dp), placeholder = { Text("ابحث عن تطبيق أو لعبة", color = Muted) },
                        leadingIcon = { Text("⌕", color = Electric, fontSize = 25.sp) })
                }
                item {
                    val categories = listOf("" to "الكل", "mod-apps" to "تطبيقات MOD", "mod-games" to "ألعاب MOD", "open-source-apps" to "مفتوحة المصدر", "open-source-games" to "ألعاب مفتوحة", "system-tools" to "أدوات النظام")
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        categories.forEach { (slug, label) ->
                            val active = selectedCategory == slug
                            Box(Modifier.clip(RoundedCornerShape(22.dp)).background(if (active) Electric else Panel)
                                .border(1.dp, if (active) Electric else Color(0xFF2A3552), RoundedCornerShape(22.dp))
                                .clickable { selectedCategory = slug }.padding(horizontal = 15.dp, vertical = 9.dp)) {
                                Text(label, color = if (active) Ink else Color(0xFFDCE2F7), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
                if (apps.any { it.featured }) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text("اختيارات المحررين", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold)
                                Text("مختارة لك", color = Gold, fontSize = 10.sp)
                            }
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(11.dp), contentPadding = PaddingValues(end = 1.dp)) {
                                items(apps.filter { it.featured }.take(8), key = { "featured-" + it.id }) { app ->
                                    Column(Modifier.width(132.dp).clip(RoundedCornerShape(20.dp))
                                        .background(Panel).border(1.dp, Line, RoundedCornerShape(20.dp))
                                        .clickable { selectedApp = app }.padding(12.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(7.dp)) {
                                        AppMark(app.name, Modifier.size(76.dp), app.iconUrl)
                                        Text(app.name, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(app.developer, color = Muted, fontSize = 9.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                            }
                        }
                    }
                }
                item {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("كل التطبيقات والألعاب", fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                        Text(apps.size.toString() + " تطبيق", color = Muted, fontSize = 11.sp)
                    }
                }
                if (loading && apps.isEmpty()) item { Text("جارٍ تحميل التطبيقات…", color = Muted) }
                if (!loading && apps.isEmpty()) item {
                    PanelCard {
                        Text(if (api.baseUrl.isBlank()) "اربط المتجر بالخادم أولاً" else "لا توجد تطبيقات منشورة حالياً", fontWeight = FontWeight.Bold)
                        Text(if (api.baseUrl.isBlank()) "افتح الإعدادات وأدخل رابط API الآمن حتى تظهر التطبيقات الحقيقية." else "سيظهر هنا كل تطبيق ينشره مدير المتجر.", color = Muted, fontSize = 12.sp)
                        if (api.baseUrl.isBlank()) Button(onClick = { selectedTab = 2 }, modifier = Modifier.fillMaxWidth()) { Text("إعداد الاتصال") }
                    }
                }
                items(apps, key = { it.id }) { app -> AppRow(app) { selectedApp = app } }
                item {
                    PanelCard {
                        Text("تحتاج إلى اشتراك للتنزيل؟", fontWeight = FontWeight.Bold)
                        Text("أدخل كود الاشتراك مرة واحدة، وبعد التفعيل يمكنك تنزيل التطبيقات طوال مدة صلاحية اشتراكك.", color = Muted, fontSize = 12.sp)
                        Button(onClick = { if (token == null) showAuth = true else showRedeem = true }, modifier = Modifier.fillMaxWidth()) { Text("تفعيل كود الاشتراك") }
                    }
                }
            }
        }
    }

    if (showAuth) {
        AlertDialog(onDismissRequest = { showAuth = false }, title = { Text(if (registerMode) "إنشاء حساب" else "تسجيل الدخول") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    if (registerMode) OutlinedTextField(value = displayName, onValueChange = { displayName = it }, label = { Text("الاسم") }, singleLine = true)
                    OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("البريد الإلكتروني") }, singleLine = true)
                    OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("كلمة المرور") }, singleLine = true, visualTransformation = PasswordVisualTransformation())
                    TextButton(onClick = { registerMode = !registerMode }) { Text(if (registerMode) "لديك حساب؟ سجّل الدخول" else "ليس لديك حساب؟ أنشئ حساباً") }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch {
                        try {
                            val result = if (registerMode) api.register(displayName, email, password) else api.login(email, password)
                            token = result.optString("token")
                            showAuth = false
                            password = ""
                            message = "تم تسجيل الدخول بنجاح."
                            refreshSubscription()
                        } catch (e: Exception) { message = e.message ?: "تعذر تسجيل الدخول" }
                    }
                }) { Text(if (registerMode) "إنشاء" else "دخول") }
            },
            dismissButton = { TextButton(onClick = { showAuth = false }) { Text("إلغاء") } }
        )
    }
    if (showRedeem) {
        AlertDialog(onDismissRequest = { showRedeem = false }, title = { Text("تفعيل كود الاشتراك") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("أدخل الكود الذي استلمته من إدارة المتجر.", color = Muted, fontSize = 12.sp)
                    OutlinedTextField(value = activationCode, onValueChange = { activationCode = it.uppercase() }, label = { Text("كود الاشتراك") }, singleLine = true)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    if (api.token == null) { showRedeem = false; showAuth = true }
                    else scope.launch {
                        try {
                            api.redeem(activationCode)
                            activationCode = ""
                            showRedeem = false
                            refreshSubscription()
                            message = "تم تفعيل الاشتراك. يمكنك الآن تنزيل التطبيقات."
                            selectedApp?.let { startDownload(it) }
                        } catch (e: Exception) { message = e.message ?: "الكود غير صالح أو مستخدم." }
                    }
                }) { Text("تفعيل") }
            },
            dismissButton = { TextButton(onClick = { showRedeem = false }) { Text("إلغاء") } }
        )
    }
}

@Composable
private fun PanelCard(content: @Composable () -> Unit) {
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp))
            .background(Brush.linearGradient(listOf(Color(0xFF172139), Color(0xFF101728), Color(0xFF111629))))
            .border(1.dp, Line, RoundedCornerShape(24.dp))
    ) {
        Column(Modifier.padding(19.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) { content() }
    }
}

@Composable
private fun StoreHero(app: StoreApp?, onExplore: () -> Unit, onOpen: (StoreApp) -> Unit) {
    Box(
        Modifier.fillMaxWidth().height(226.dp).clip(RoundedCornerShape(28.dp))
            .background(Brush.linearGradient(listOf(Color(0xFF31275F), Color(0xFF1C294A), Color(0xFF103744))))
            .clickable(enabled = app != null) { app?.let(onOpen) }
            .padding(20.dp)
    ) {
        Box(Modifier.size(190.dp).align(Alignment.TopEnd).clip(CircleShape)
            .background(Brush.radialGradient(listOf(Color(0x557DCEEA), Color.Transparent))))
        Column(Modifier.align(Alignment.BottomStart).fillMaxWidth(0.72f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("ANDROID STORE  /  EDITOR'S PICK", color = Cyan, fontSize = 9.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 1.4.sp)
            Text(if (app != null) app.name else "اكتشف عالم تطبيقاتك", color = Color.White, fontSize = 26.sp, lineHeight = 31.sp, fontWeight = FontWeight.ExtraBold)
            Text(if (app != null) app.description else "تطبيقات وألعاب مختارة في مكان واحد", color = Color(0xFFD7DDF0), fontSize = 11.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Surface(color = Electric, shape = RoundedCornerShape(30.dp), modifier = Modifier.clickable(onClick = onExplore)) {
                    Text("استكشف MOD", color = Ink, fontSize = 11.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 15.dp, vertical = 9.dp))
                }
                Text("مختارات المتجر", color = Color(0xFFCAD3E8), fontSize = 10.sp)
            }
        }
        if (app != null) {
            AppMark(app.name, Modifier.size(94.dp).align(Alignment.TopEnd), app.iconUrl)
            Surface(color = Color(0x33202038), shape = RoundedCornerShape(20.dp), modifier = Modifier.align(Alignment.TopStart)) {
                Text("مميز", color = Gold, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp))
            }
        }
    }
}

@Composable
private fun AppMark(name: String, modifier: Modifier = Modifier, iconUrl: String? = null) {
    Box(modifier.clip(RoundedCornerShape(21.dp)).background(Brush.linearGradient(listOf(Electric, Cyan))), contentAlignment = Alignment.Center) {
        if (!iconUrl.isNullOrBlank()) {
            AsyncImage(model = iconUrl, contentDescription = name, contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize().clip(RoundedCornerShape(21.dp)))
        } else {
            Text(name.take(1).uppercase(), color = Ink, fontSize = 30.sp, fontWeight = FontWeight.Black)
        }
    }
}

@Composable
private fun AppRow(app: StoreApp, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(23.dp))
            .background(Brush.linearGradient(listOf(Color(0xFF151F35), Color(0xFF101728))))
            .border(1.dp, Line, RoundedCornerShape(23.dp)).clickable(onClick = onClick).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)
    ) {
        AppMark(app.name, Modifier.size(66.dp), app.iconUrl)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(app.name, fontWeight = FontWeight.Bold, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (app.featured) Text("مختار", color = Gold, fontSize = 9.sp, fontWeight = FontWeight.Bold)
            }
            Text(app.developer, color = Cyan, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(app.description, color = Muted, fontSize = 11.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 16.sp)
            Text((app.versionName ?: "قريباً") + "  •  " + formatSize(app.sizeBytes), color = Color(0xFF73819F), fontSize = 10.sp)
        }
        Text("›", color = Electric, fontSize = 29.sp, fontWeight = FontWeight.Light)
    }
}

private fun formatSize(bytes: Long): String = when {
    bytes <= 0 -> "—"
    bytes < 1024 * 1024 -> (bytes / 1024).toString() + " KB"
    else -> String.format("%.1f MB", bytes / (1024.0 * 1024.0))
}
