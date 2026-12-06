package com.androidstore

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class StoreApp(
    val id: String,
    val slug: String,
    val name: String,
    val developer: String,
    val description: String,
    val iconUrl: String?,
    val featured: Boolean,
    val versionId: String?,
    val versionName: String?,
    val sizeBytes: Long
)

data class StoreSubscription(val status: String, val plan: String, val endsAt: String)

class StoreApi(private val context: Context) {
    private val prefs = context.getSharedPreferences("android_store", Context.MODE_PRIVATE)
    val token: String? get() = prefs.getString("token", null)
    val baseUrl: String get() = (prefs.getString("api_base", BuildConfig.API_BASE_URL) ?: "").trim().trimEnd('/')

    fun saveBaseUrl(value: String) {
        prefs.edit().putString("api_base", value.trim().trimEnd('/')).apply()
    }
    fun saveToken(value: String?) {
        prefs.edit().putString("token", value).apply()
    }

    suspend fun request(path: String, method: String = "GET", body: JSONObject? = null): JSONObject =
        withContext(Dispatchers.IO) {
            if (baseUrl.isBlank()) throw StoreApiException(0, "أدخل رابط الخادم أولاً من الإعدادات.")
            if (!baseUrl.startsWith("https://")) throw StoreApiException(0, "لأمان حسابك يجب أن يبدأ رابط الخادم بـ HTTPS.")
            val connection = (URL(baseUrl + path).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 12_000
                readTimeout = 25_000
                setRequestProperty("Accept", "application/json")
                token?.let { setRequestProperty("Authorization", "Bearer $it") }
                if (body != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=utf-8")
                }
            }
            try {
                if (body != null) connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                val status = connection.responseCode
                val stream = if (status in 200..299) connection.inputStream else connection.errorStream
                val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
                val json = if (text.isBlank()) JSONObject() else JSONObject(text)
                if (status !in 200..299) throw StoreApiException(status, json.optString("error", "تعذر تنفيذ الطلب"))
                json
            } finally { connection.disconnect() }
        }

    suspend fun apps(search: String = ""): List<StoreApp> {
        val suffix = if (search.isBlank()) "" else "?search=" + Uri.encode(search)
        val items = request("/api/apps$suffix").optJSONArray("items") ?: JSONArray()
        return (0 until items.length()).mapNotNull { index ->
            val item = items.optJSONObject(index) ?: return@mapNotNull null
            val version = item.optJSONObject("latest_version")
            StoreApp(
                id = item.optString("id"),
                slug = item.optString("slug"),
                name = item.optString("name"),
                developer = item.optString("developer"),
                description = item.optString("description"),
                iconUrl = item.optString("icon_url").takeIf { it.isNotBlank() && it != "null" },
                featured = item.optBoolean("featured"),
                versionId = version?.optString("id")?.takeIf { !it.isNullOrBlank() && it != "null" },
                versionName = version?.optString("versionName"),
                sizeBytes = version?.optLong("sizeBytes") ?: 0L
            )
        }
    }

    suspend fun login(email: String, password: String): JSONObject {
        val result = request("/api/auth/login", "POST", JSONObject().put("email", email).put("password", password))
        saveToken(result.optString("token"))
        return result
    }

    suspend fun register(name: String, email: String, password: String): JSONObject {
        val result = request("/api/auth/register", "POST", JSONObject().put("displayName", name).put("email", email).put("password", password))
        saveToken(result.optString("token"))
        return result
    }

    suspend fun redeem(code: String) = request("/api/subscriptions/redeem", "POST", JSONObject().put("code", code))

    suspend fun subscription(): StoreSubscription? {
        val result = request("/api/auth/me")
        val sub = result.optJSONObject("subscription") ?: return null
        return StoreSubscription(sub.optString("status"), sub.optString("plan_name"), sub.optString("ends_at"))
    }

    suspend fun download(app: StoreApp) {
        val versionId = app.versionId ?: throw StoreApiException(404, "لا يوجد إصدار منشور لهذا التطبيق حالياً.")
        val result = request("/api/downloads/$versionId", "POST", JSONObject())
        val url = result.optString("downloadUrl")
        if (!url.startsWith("https://")) throw StoreApiException(500, "رابط التنزيل غير صالح.")
        withContext(Dispatchers.Main) {
            val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val request = DownloadManager.Request(Uri.parse(url))
                .setTitle(app.name)
                .setDescription("جارٍ تنزيل " + app.name + " من Android Store")
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, app.slug + "-" + (app.versionName ?: "latest") + ".apk")
            manager.enqueue(request)
        }
    }
}
class StoreApiException(val status: Int, override val message: String) : Exception(message)
