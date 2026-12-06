package com.androidstore

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.style.TextAlign

class MainActivity : ComponentActivity() { override fun onCreate(savedInstanceState: Bundle?) { super.onCreate(savedInstanceState); setContent { StoreHome() } } }
@Composable fun StoreHome(){ MaterialTheme(colorScheme=darkColorScheme(primary=androidx.compose.ui.graphics.Color(0xFF8796FF),surface=androidx.compose.ui.graphics.Color(0xFF11182E))){ CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl){ LazyColumn(modifier=Modifier.fillMaxSize().padding(20.dp),verticalArrangement=Arrangement.spacedBy(18.dp)){ item{Text("ANDROID STORE",style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.primary);Text("اكتشف تطبيقاتك المفضلة",style=MaterialTheme.typography.headlineMedium);Text("تصفح بحرية، والتحميل متاح للمشتركين فقط.",color=MaterialTheme.colorScheme.onSurfaceVariant)};item{OutlinedTextField(value="",onValueChange={},label={Text("ابحث عن تطبيق أو لعبة")},modifier=Modifier.fillMaxWidth(),singleLine=true)};item{Text("الأقسام",style=MaterialTheme.typography.titleLarge)};item{Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){listOf("كل التطبيقات","الألعاب","المميزة").forEach{AssistChip(onClick={},label={Text(it)})}}};item{Card(modifier=Modifier.fillMaxWidth()){Column(Modifier.padding(18.dp)){Text("حالة الاشتراك",style=MaterialTheme.typography.titleMedium);Text("سجّل الدخول وفعّل كود الاشتراك للبدء بالتحميل.",modifier=Modifier.padding(top=8.dp),textAlign=TextAlign.Start);Button(onClick={},modifier=Modifier.padding(top=14.dp)){Text("تفعيل كود")}}}} } } } }
