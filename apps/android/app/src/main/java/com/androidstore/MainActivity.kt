package com.androidstore

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.ImageLoader
import coil.compose.AsyncImage
import coil.decode.SvgDecoder
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val Night = Color(0xFF090D16)
private val SurfaceA = Color(0xFF121A2A)
private val SurfaceB = Color(0xFF18243A)
private val Edge = Color(0xFF263650)
private val TextMain = Color(0xFFF4F6FC)
private val TextSoft = Color(0xFF9AA8BD)
private val Violet = Color(0xFF9C8BFF)
private val Aqua = Color(0xFF70DCE2)
private val Amber = Color(0xFFFFD18B)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { AndroidStoreApp() }
    }
}

@Composable
fun AndroidStoreApp() {
    val context = LocalContext.current
    val imageLoader = remember {
        ImageLoader.Builder(context).components { add(SvgDecoder.Factory()) }.crossfade(true).build()
    }
    MaterialTheme(colorScheme = darkColorScheme(
        background = Night, surface = SurfaceA, primary = Violet, secondary = Aqua,
        onBackground = TextMain, onSurface = TextMain, onSurfaceVariant = TextSoft
    )) {
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
            StoreHome(imageLoader)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StoreHome(imageLoader: ImageLoader) {
    val context = LocalContext.current
    val api = remember { StoreApi(context) }
    val scope = rememberCoroutineScope()
    var search by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("") }
    var apps by remember { mutableStateOf<List<StoreApp>>(emptyList()) }
    var selectedApp by remember { mutableStateOf<StoreApp?>(null) }
    var tab by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(false) }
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

    suspend fun refreshApps(term: String = search, filter: String = category) {
        if (api.baseUrl.isBlank()) { apps = emptyList(); return }
        loading = true
        try { apps = api.apps(term, filter); message = "" }
        catch (e: Exception) { message = e.message ?: "تعذر تحميل المتجر" }
        finally { loading = false }
    }
    suspend fun refreshSubscription() {
        if (api.token == null) { subscription = null; return }
        try { subscription = api.subscription() }
        catch (e: Exception) { message = e.message ?: "تعذر جلب الاشتراك" }
    }
    LaunchedEffect(api.baseUrl) { refreshApps("") }
    LaunchedEffect(search, category, api.baseUrl) { delay(300); refreshApps(search, category) }
    LaunchedEffect(token) { refreshSubscription() }

    fun startDownload(app: StoreApp) {
        if (api.token == null) { showAuth = true; message = "سجّل الدخول أولاً لتنزيل التطبيقات."; return }
        scope.launch {
            try {
                api.download(app)
                message = "بدأ تنزيل ${app.name}. ستجد الملف في مجلد التنزيلات."
            } catch (e: StoreApiException) {
                if (e.status == 402) { selectedApp = app; showRedeem = true } else message = e.message
            } catch (e: Exception) { message = e.message ?: "فشل التنزيل" }
        }
    }

    Scaffold(
        containerColor = Night,
        bottomBar = {
            NavigationBar(
                modifier = Modifier.navigationBarsPadding().height(72.dp),
                containerColor = Color(0xFF0E1421),
                tonalElevation = 0.dp
            ) {
                listOf("المتجر" to "⌂", "اشتراكي" to "◉", "حسابي" to "●").forEachIndexed { index, item ->
                    NavigationBarItem(
                        selected = tab == index,
                        onClick = { tab = index; selectedApp = null },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = Violet, indicatorColor = Color(0xFF302A50),
                            unselectedIconColor = TextSoft, selectedTextColor = TextMain,
                            unselectedTextColor = TextSoft
                        ),
                        icon = { Text(item.second, fontSize = 21.sp, fontWeight = FontWeight.Bold) },
                        label = { Text(item.first, fontSize = 10.sp, fontWeight = if (tab == index) FontWeight.Bold else FontWeight.Medium) }
                    )
                }
            }
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(horizontal = 17.dp, vertical = 15.dp),
            verticalArrangement = Arrangement.spacedBy(19.dp)
        ) {
            item {
                StoreTopBar(
                    title = when {
                        selectedApp != null -> "تفاصيل التطبيق"
                        tab == 1 -> "اشتراكك"
                        tab == 2 -> "حسابك"
                        else -> "اكتشف تطبيقات تستحق التجربة"
                    },
                    onAccount = { tab = 2; selectedApp = null }
                )
            }
            if (message.isNotBlank()) item { Notice(message) }

            if (tab == 0 && selectedApp == null) {
                item {
                    SearchBox(search = search, onSearch = { search = it })
                }
                item {
                    CategoryRail(category = category, onSelect = { category = it })
                }
                item {
                    EditorialHeader("اختيارات المتجر", "مختارة بعناية")
                }
                item {
                    val featured = apps.filter { it.featured }
                    if (featured.isEmpty()) {
                        FeaturedFallback()
                    } else {
                        LazyRow(
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            contentPadding = PaddingValues(end = 1.dp)
                        ) {
                            items(featured.take(8), key = { "feature-" + it.id }) { app ->
                                FeaturedTile(app, imageLoader) { selectedApp = app }
                            }
                        }
                    }
                }
                item {
                    EditorialHeader("اكتشف المزيد", "${apps.size} تطبيق")
                }
                if (loading && apps.isEmpty()) item { LoadingPanel() }
                if (!loading && apps.isEmpty()) item { EmptyPanel(onSettings = { tab = 2 }) }
                items(apps, key = { it.id }) { app ->
                    StoreAppRow(app, imageLoader, onClick = { selectedApp = app }, onDownload = { startDownload(app) })
                }
                item { SubscriptionPromo(onClick = { if (token == null) showAuth = true else showRedeem = true }) }
            } else if (tab == 0 && selectedApp != null) {
                item {
                    AppDetails(
                        app = selectedApp!!,
                        imageLoader = imageLoader,
                        onDownload = { startDownload(selectedApp!!) },
                        onBack = { selectedApp = null }
                    )
                }
            } else if (tab == 1) {
                item {
                    SubscriptionScreen(
                        token = token,
                        subscription = subscription,
                        onLogin = { showAuth = true },
                        onRedeem = { if (token == null) showAuth = true else showRedeem = true }
                    )
                }
            } else {
                item {
                    AccountScreen(
                        token = token,
                        onLogin = { showAuth = true },
                        onLogout = {
                            api.saveToken(null); token = null; subscription = null
                            message = "تم تسجيل الخروج."
                        }
                    )
                }
                item { AboutStore() }
            }
        }
    }

    if (showAuth) {
        AlertDialog(
            onDismissRequest = { showAuth = false },
            title = { Text(if (registerMode) "إنشاء حساب جديد" else "تسجيل الدخول") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    if (registerMode) OutlinedTextField(value = displayName, onValueChange = { displayName = it }, label = { Text("الاسم") }, singleLine = true)
                    OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("البريد الإلكتروني") }, singleLine = true)
                    OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("كلمة المرور") }, singleLine = true, visualTransformation = PasswordVisualTransformation())
                    TextButton(onClick = { registerMode = !registerMode }) {
                        Text(if (registerMode) "لديك حساب؟ سجّل الدخول" else "ليس لديك حساب؟ أنشئ حساباً")
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch {
                        try {
                            val result = if (registerMode) api.register(displayName, email, password) else api.login(email, password)
                            token = result.optString("token")
                            showAuth = false; password = ""; message = "تم تسجيل الدخول بنجاح."
                            refreshSubscription()
                        } catch (e: Exception) { message = e.message ?: "تعذر تسجيل الدخول" }
                    }
                }) { Text(if (registerMode) "إنشاء الحساب" else "دخول") }
            },
            dismissButton = { TextButton(onClick = { showAuth = false }) { Text("إلغاء") } }
        )
    }
    if (showRedeem) {
        AlertDialog(
            onDismissRequest = { showRedeem = false },
            title = { Text("تفعيل الاشتراك") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    Text("أدخل كود الاشتراك الذي استلمته من إدارة المتجر.", color = TextSoft, fontSize = 12.sp)
                    OutlinedTextField(value = activationCode, onValueChange = { activationCode = it.uppercase() }, label = { Text("كود الاشتراك") }, singleLine = true)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    if (api.token == null) { showRedeem = false; showAuth = true }
                    else scope.launch {
                        try {
                            api.redeem(activationCode)
                            activationCode = ""; showRedeem = false
                            refreshSubscription(); message = "تم تفعيل الاشتراك."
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
private fun StoreTopBar(title: String, onAccount: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Text("ANDROID STORE", color = Aqua, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 2.2.sp)
            Text(title, color = TextMain, fontSize = 23.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 29.sp)
        }
        Box(
            Modifier.size(46.dp).clip(CircleShape)
                .background(Brush.linearGradient(listOf(Violet, Aqua)))
                .clickable(onClick = onAccount),
            contentAlignment = Alignment.Center
        ) { Text("A", color = Night, fontWeight = FontWeight.Black, fontSize = 19.sp) }
    }
}

@Composable
private fun SearchBox(search: String, onSearch: (String) -> Unit) {
    OutlinedTextField(
        value = search,
        onValueChange = onSearch,
        modifier = Modifier.fillMaxWidth(),
        singleLine = true,
        shape = RoundedCornerShape(18.dp),
        placeholder = { Text("ابحث عن تطبيق أو لعبة", color = TextSoft) },
        leadingIcon = { Text("⌕", color = Violet, fontSize = 26.sp) },
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = Violet, unfocusedBorderColor = Edge,
            focusedContainerColor = SurfaceA, unfocusedContainerColor = SurfaceA,
            cursorColor = Violet
        )
    )
}

@Composable
private fun CategoryRail(category: String, onSelect: (String) -> Unit) {
    val categories = listOf(
        "" to "الكل", "mod-apps" to "تطبيقات MOD", "mod-games" to "ألعاب MOD",
        "open-source-apps" to "مفتوحة المصدر", "open-source-games" to "ألعاب مفتوحة", "system-tools" to "أدوات"
    )
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(categories) { (slug, label) ->
            val selected = category == slug
            Surface(
                onClick = { onSelect(slug) },
                shape = RoundedCornerShape(30.dp),
                color = if (selected) Violet else SurfaceA,
                border = if (selected) null else androidx.compose.foundation.BorderStroke(1.dp, Edge)
            ) {
                Text(
                    label,
                    color = if (selected) Night else TextSoft,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 15.dp, vertical = 10.dp)
                )
            }
        }
    }
}

@Composable
private fun EditorialHeader(title: String, trailing: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Text(title, fontSize = 18.sp, color = TextMain, fontWeight = FontWeight.ExtraBold)
        Text(trailing, fontSize = 10.sp, color = Aqua, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun FeaturedFallback() {
    Box(
        Modifier.fillMaxWidth().height(176.dp).clip(RoundedCornerShape(25.dp))
            .background(Brush.linearGradient(listOf(Color(0xFF26214A), Color(0xFF163344), Color(0xFF172033))))
            .padding(20.dp),
        contentAlignment = Alignment.BottomStart
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("EDITOR'S COLLECTION", color = Aqua, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
            Text("عالم من التطبيقات والألعاب", color = TextMain, fontSize = 23.sp, fontWeight = FontWeight.ExtraBold)
            Text("اكتشف أدوات جديدة تستحق مكاناً على هاتفك", color = TextSoft, fontSize = 12.sp)
        }
    }
}

@Composable
private fun FeaturedTile(app: StoreApp, imageLoader: ImageLoader, onClick: () -> Unit) {
    Column(
        Modifier.width(148.dp).clip(RoundedCornerShape(21.dp))
            .background(SurfaceA).border(1.dp, Edge, RoundedCornerShape(21.dp))
            .clickable(onClick = onClick).padding(13.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp)
    ) {
        AppIcon(app, imageLoader, Modifier.size(88.dp).align(Alignment.CenterHorizontally))
        Text(app.name, color = TextMain, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(app.developer, color = TextSoft, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text("عرض التفاصيل  ›", color = Aqua, fontSize = 10.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun StoreAppRow(app: StoreApp, imageLoader: ImageLoader, onClick: () -> Unit, onDownload: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(21.dp))
            .background(SurfaceA).border(1.dp, Edge, RoundedCornerShape(21.dp))
            .clickable(onClick = onClick).padding(13.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(13.dp)
    ) {
        AppIcon(app, imageLoader, Modifier.size(65.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(app.name, color = TextMain, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(app.developer, color = Aqua, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(app.description, color = TextSoft, fontSize = 10.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 15.sp)
            Text(app.versionName?.let { "الإصدار $it" } ?: "لا يوجد إصدار بعد", color = Color(0xFF7888A3), fontSize = 9.sp)
        }
        Surface(
            onClick = onDownload,
            color = Color(0xFF282344),
            shape = RoundedCornerShape(13.dp)
        ) {
            Text("تنزيل", color = Violet, fontSize = 11.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp))
        }
    }
}

@Composable
private fun AppIcon(app: StoreApp, imageLoader: ImageLoader, modifier: Modifier = Modifier) {
    Box(
        modifier.clip(RoundedCornerShape(20.dp)).background(Color(0xFF202B40)),
        contentAlignment = Alignment.Center
    ) {
        if (!app.iconUrl.isNullOrBlank()) {
            AsyncImage(
                model = app.iconUrl,
                imageLoader = imageLoader,
                contentDescription = app.name,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize().clip(RoundedCornerShape(20.dp))
            )
        } else {
            Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Color(0xFF302B55), Color(0xFF163D4A)))), contentAlignment = Alignment.Center) {
                Text("✦", color = Aqua, fontSize = 28.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun AppDetails(app: StoreApp, imageLoader: ImageLoader, onDownload: () -> Unit, onBack: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(SurfaceA)
            .border(1.dp, Edge, RoundedCornerShape(26.dp)).padding(19.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        AppIcon(app, imageLoader, Modifier.size(124.dp))
        Text(app.name, color = TextMain, fontSize = 25.sp, fontWeight = FontWeight.ExtraBold)
        Text(app.developer, color = Aqua, fontSize = 12.sp)
        Text(app.description, color = TextSoft, fontSize = 13.sp, lineHeight = 21.sp)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
            DetailMetric("الإصدار", app.versionName ?: "—")
            DetailMetric("الحجم", formatSize(app.sizeBytes))
            DetailMetric("التنزيل", if (app.versionId == null) "قريباً" else "متاح")
        }
        Button(
            onClick = onDownload,
            enabled = app.versionId != null,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            shape = RoundedCornerShape(16.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Violet, contentColor = Night)
        ) {
            Text(if (app.versionId == null) "الإصدار غير متوفر حالياً" else "تنزيل مع الاشتراك", fontWeight = FontWeight.Bold)
        }
        TextButton(onClick = onBack) { Text("العودة للمتجر", color = TextSoft) }
    }
}

@Composable
private fun DetailMetric(label: String, value: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Text(value, color = TextMain, fontSize = 12.sp, fontWeight = FontWeight.Bold)
        Text(label, color = TextSoft, fontSize = 10.sp)
    }
}

@Composable
private fun SubscriptionScreen(
    token: String?,
    subscription: StoreSubscription?,
    onLogin: () -> Unit,
    onRedeem: () -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(25.dp))
                .background(Brush.linearGradient(listOf(Color(0xFF29224E), Color(0xFF172D42))))
                .padding(21.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text("عضوية المتجر", color = Aqua, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            Text(
                if (token == null) "افتح مزايا التنزيل" else subscription?.plan ?: "اشتراكك بانتظار التفعيل",
                color = TextMain, fontSize = 23.sp, fontWeight = FontWeight.ExtraBold
            )
            Text(
                when {
                    token == null -> "سجّل الدخول حتى تتابع اشتراكك وتفعّل كود العضوية."
                    subscription == null -> "ما عندك اشتراك فعال حالياً. فعّل كوداً للبدء."
                    else -> "حالة الاشتراك: ${subscription.status} • ينتهي: ${subscription.endsAt}"
                },
                color = Color(0xFFD0D8E8), fontSize = 12.sp, lineHeight = 19.sp
            )
            Button(
                onClick = if (token == null) onLogin else onRedeem,
                modifier = Modifier.fillMaxWidth().height(50.dp),
                shape = RoundedCornerShape(15.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Violet, contentColor = Night)
            ) { Text(if (token == null) "تسجيل الدخول" else if (subscription == null) "تفعيل كود الاشتراك" else "تجديد الاشتراك", fontWeight = FontWeight.Bold) }
        }
        InfoPanel("تصفح بحرية", "استكشف التطبيقات والألعاب وشاهد تفاصيلها قبل الاشتراك.")
        InfoPanel("تفعيل مرة واحدة", "أدخل كود الاشتراك مرة واحدة. وبعد التفعيل يمكنك التنزيل طوال مدة صلاحية الاشتراك.")
        InfoPanel("تنزيل محمي", "يتحقق الخادم من صلاحية اشتراكك قبل إصدار رابط التنزيل.")
    }
}

@Composable
private fun AccountScreen(token: String?, onLogin: () -> Unit, onLogout: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(25.dp)).background(SurfaceA)
            .border(1.dp, Edge, RoundedCornerShape(25.dp)).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(13.dp)
    ) {
        Box(Modifier.size(62.dp).clip(CircleShape).background(Brush.linearGradient(listOf(Violet, Aqua))), contentAlignment = Alignment.Center) {
            Text("●", color = Night, fontSize = 24.sp)
        }
        Text(if (token == null) "أهلاً بك في Android Store" else "حسابك جاهز", color = TextMain, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold)
        Text(if (token == null) "سجّل الدخول للوصول إلى اشتراكك والتنزيلات المحمية." else "تم تسجيل الدخول. يمكنك إدارة اشتراكك من تبويب الاشتراك.", color = TextSoft, fontSize = 12.sp, lineHeight = 19.sp)
        Button(
            onClick = if (token == null) onLogin else onLogout,
            modifier = Modifier.fillMaxWidth().height(50.dp),
            shape = RoundedCornerShape(15.dp),
            colors = ButtonDefaults.buttonColors(containerColor = if (token == null) Violet else Color(0xFF512D3A), contentColor = Color.White)
        ) { Text(if (token == null) "تسجيل الدخول / إنشاء حساب" else "تسجيل الخروج", fontWeight = FontWeight.Bold) }
    }
}

@Composable
private fun AboutStore() {
    InfoPanel("عن المتجر", "Android Store يجمع تطبيقات وألعاباً مختارة في مكان واحد. نعرض معلومات التطبيق بوضوح، ويظهر توفر التنزيل حسب الإصدارات التي ينشرها مدير المتجر.")
    InfoPanel("ملاحظة", "بعض التطبيقات قد تظهر في المتجر قبل إضافة ملف APK الخاص بها. عند توفر الإصدار سيظهر زر التنزيل.")
}

@Composable
private fun SubscriptionPromo(onClick: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp))
            .background(Brush.linearGradient(listOf(Color(0xFF252044), Color(0xFF152D3B))))
            .padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp)
    ) {
        Text("جاهز للتنزيل؟", color = TextMain, fontSize = 17.sp, fontWeight = FontWeight.ExtraBold)
        Text("فعّل اشتراكك مرة واحدة واستمتع بالتنزيل طوال مدة الاشتراك.", color = TextSoft, fontSize = 11.sp, lineHeight = 17.sp)
        Button(onClick = onClick, shape = RoundedCornerShape(14.dp), colors = ButtonDefaults.buttonColors(containerColor = Violet, contentColor = Night)) {
            Text("تفعيل الاشتراك", fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun InfoPanel(title: String, body: String) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(21.dp)).background(SurfaceA)
            .border(1.dp, Edge, RoundedCornerShape(21.dp)).padding(17.dp),
        verticalArrangement = Arrangement.spacedBy(7.dp)
    ) {
        Text(title, color = TextMain, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Text(body, color = TextSoft, fontSize = 11.sp, lineHeight = 18.sp)
    }
}

@Composable
private fun Notice(message: String) {
    Surface(color = Color(0xFF1D2B3F), shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
        Text(message, color = Color(0xFFDCE8F5), modifier = Modifier.padding(13.dp), fontSize = 11.sp)
    }
}

@Composable
private fun LoadingPanel() {
    InfoPanel("جارٍ تحميل المتجر", "لحظات ونجهز لك التطبيقات والألعاب المتاحة.")
}

@Composable
private fun EmptyPanel(onSettings: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(SurfaceA)
            .border(1.dp, Edge, RoundedCornerShape(22.dp)).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp)
    ) {
        Text("المتجر فارغ حالياً", color = TextMain, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        Text("تحقق من اتصال المتجر أو انتظر نشر التطبيقات من لوحة الإدارة.", color = TextSoft, fontSize = 11.sp)
        TextButton(onClick = onSettings) { Text("الحساب والإعدادات", color = Aqua) }
    }
}

private fun formatSize(bytes: Long): String = when {
    bytes <= 0 -> "—"
    bytes < 1024 * 1024 -> (bytes / 1024).toString() + " KB"
    else -> String.format("%.1f MB", bytes / (1024.0 * 1024.0))
}
