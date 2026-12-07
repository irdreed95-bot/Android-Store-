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
import java.net.URI
import java.net.UnknownHostException
import java.net.SocketTimeoutException
import javax.net.ssl.SSLHandshakeException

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

    suspend fun testConnection(value: String): String = withContext(Dispatchers.IO) {
        val candidate = value.trim().trimEnd('/')
        val parsed = try { URI(candidate) } catch (_: Exception) {
            throw StoreApiException(0, "رابط الخادم غير صحيح. أدخل العنوان الأساسي كاملاً.")
        }
        if (!parsed.scheme.equals("https", ignoreCase = true) || parsed.host.isNullOrBlank() ||
            parsed.rawUserInfo != null || parsed.rawQuery != null || parsed.rawFragment != null ||
            (parsed.path.isNotBlank() && parsed.path != "/" && parsed.path != "/functions/v1/android-store-api")) {
            throw StoreApiException(0, "أدخل رابط HTTPS الخاص بـ Android Store API فقط، من دون /api أو /health.")
        }
        val connection = (URL("$candidate/health").openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8_000
            readTimeout = 8_000
            setRequestProperty("Accept", "application/json")
        }
        try {
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            val json = try { JSONObject(text) } catch (_: Exception) {
                throw StoreApiException(status, "الخادم ردّ ببيانات غير مفهومة. تأكد أنك أدخلت رابط API الصحيح.")
            }
            if (status !in 200..299 || !json.optBoolean("ok") || json.optString("service") != "android-store-api") {
                throw StoreApiException(status, "لم يتم العثور على Android Store API على هذا العنوان.")
            }
            json.optString("serverTime")
        } catch (e: StoreApiException) {
            throw e
        } catch (_: UnknownHostException) {
            throw StoreApiException(0, "تعذر العثور على الخادم. تحقق من الرابط أو DNS.")
        } catch (_: SocketTimeoutException) {
            throw StoreApiException(0, "انتهت مهلة الاتصال بالخادم. حاول لاحقاً.")
        } catch (_: SSLHandshakeException) {
            throw StoreApiException(0, "تعذر إنشاء اتصال HTTPS آمن مع الخادم.")
        } catch (e: Exception) {
            throw StoreApiException(0, e.message ?: "تعذر الاتصال بالخادم.")
        } finally {
            connection.disconnect()
        }
    }

    suspend fun request(path: String, method: String = "GET", body: JSONObject? = null): JSONObject =
        withContext(Dispatchers.IO) {
            if (baseUrl.isBlank()) throw StoreApiException(0, "أدخل رابط الخادم أولاً من الإعدادات.")
            val parsed = try { URI(baseUrl) } catch (_: Exception) {
                throw StoreApiException(0, "رابط الخادم المحفوظ غير صحيح. راجعه من الإعدادات.")
            }
            if (!parsed.scheme.equals("https", ignoreCase = true) || parsed.host.isNullOrBlank() ||
                parsed.rawUserInfo != null || parsed.rawQuery != null || parsed.rawFragment != null ||
                (parsed.path.isNotBlank() && parsed.path != "/" && parsed.path != "/functions/v1/android-store-api")) {
                throw StoreApiException(0, "رابط API غير صالح. استخدم رابط Android Store API الكامل.")
            }
            val connection = try {
                (URL(baseUrl + path).openConnection() as HttpURLConnection).apply {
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
            } catch (e: Exception) {
                throw StoreApiException(0, e.message ?: "تعذر إنشاء اتصال بالخادم.")
            }
            try {
                if (body != null) connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                val status = connection.responseCode
                val stream = if (status in 200..299) connection.inputStream else connection.errorStream
                val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
                val json = try { if (text.isBlank()) JSONObject() else JSONObject(text) }
                    catch (_: Exception) { throw StoreApiException(status, "ردّ الخادم بصيغة غير صالحة (HTTP $status).") }
                if (status !in 200..299) throw StoreApiException(status, json.optString("error", "تعذر تنفيذ الطلب (HTTP $status)."))
                json
            } catch (e: StoreApiException) {
                throw e
            } catch (_: UnknownHostException) {
                throw StoreApiException(0, "تعذر العثور على الخادم. تحقق من رابط API.")
            } catch (_: SocketTimeoutException) {
                throw StoreApiException(0, "انتهت مهلة الاتصال. تحقق من أن الخادم يعمل.")
            } catch (_: SSLHandshakeException) {
                throw StoreApiException(0, "فشل اتصال HTTPS الآمن. تحقق من شهادة النطاق.")
            } catch (e: Exception) {
                throw StoreApiException(0, e.message ?: "حدث خطأ أثناء الاتصال بالخادم.")
            } finally { connection.disconnect() }
        }

    suspend fun apps(search: String = "", category: String = ""): List<StoreApp> {
        val params = mutableListOf<String>()
        if (search.isNotBlank()) params += "search=" + Uri.encode(search)
        if (category.isNotBlank()) params += "category=" + Uri.encode(category)
        val suffix = if (params.isEmpty()) "" else "?" + params.joinToString("&")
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
