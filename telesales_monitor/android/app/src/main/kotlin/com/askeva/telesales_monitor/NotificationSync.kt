package com.askeva.telesales_monitor

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Polls GET /api/user/notifications in the background so both Callers and Team Leaders receive
 * Android push notifications (due reminders, lead updates, inactivity alerts) even when the app
 * is minimized or closed.
 */
object NotificationSync {
    private const val PREFS = "askeva_notification_sync"
    private const val MAX_SEEN = 200
    private val pollLock = Any()

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun seenKey(userId: String) = "seen_ids_$userId"
    private fun initKey(userId: String) = "initialized_$userId"

    private fun loadSeen(ctx: Context, userId: String): MutableList<String> {
        val raw = prefs(ctx).getString(seenKey(userId), "[]") ?: "[]"
        val out = mutableListOf<String>()
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val v = arr.optString(i)
                if (v.isNotEmpty()) out.add(v)
            }
        } catch (_: Exception) {}
        return out
    }

    private fun saveSeen(ctx: Context, userId: String, ids: List<String>) {
        val trimmed = if (ids.size > MAX_SEEN) ids.subList(ids.size - MAX_SEEN, ids.size) else ids
        val arr = JSONArray()
        for (id in trimmed) arr.put(id)
        prefs(ctx).edit().putString(seenKey(userId), arr.toString()).apply()
    }

    @Synchronized
    fun markSeen(ctx: Context, notificationId: String) {
        if (notificationId.isEmpty()) return
        val session = CallMonitorStore.session(ctx) ?: return
        val seen = loadSeen(ctx, session.userId)
        if (!seen.contains(notificationId)) {
            seen.add(notificationId)
            saveSeen(ctx, session.userId, seen)
        }
        prefs(ctx).edit().putBoolean(initKey(session.userId), true).apply()
    }

    fun clearAll(ctx: Context) {
        try {
            prefs(ctx).edit().clear().apply()
        } catch (_: Exception) {}
    }

    private fun androidNotifId(id: String): Int = 25000 + (id.hashCode() and 0x7FFF)

    fun poll(ctx: Context) {
        synchronized(pollLock) {
            pollLocked(ctx)
        }
    }

    private fun pollLocked(ctx: Context) {
        val session = CallMonitorStore.session(ctx) ?: return
        if (session.token.isEmpty() || session.token == CallMonitorStore.authFailedToken(ctx)) return

        var conn: HttpURLConnection? = null
        try {
            val base = CallMonitorStore.baseUrl(ctx).trimEnd('/')
            conn = (URL("$base/user/notifications").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 15_000
                readTimeout = 15_000
                setRequestProperty("Authorization", "Bearer ${session.token}")
            }
            val code = conn.responseCode
            if (code !in 200..299) return
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val json = JSONObject(body)
            if (!json.optBoolean("success", false)) return
            val arr = json.optJSONArray("notifications") ?: return

            val p = prefs(ctx)
            val initialized = p.getBoolean(initKey(session.userId), false)
            val seen = loadSeen(ctx, session.userId)
            val seenSet = seen.toMutableSet()

            if (!initialized) {
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val id = item.optString("id").ifEmpty { item.optString("_id") }
                    if (id.isNotEmpty() && seenSet.add(id)) {
                        seen.add(id)
                    }
                }
                saveSeen(ctx, session.userId, seen)
                p.edit().putBoolean(initKey(session.userId), true).apply()
                return
            }

            // Iterate oldest-first so newest alerts land cleanly on top
            for (i in arr.length() - 1 downTo 0) {
                val item = arr.optJSONObject(i) ?: continue
                val id = item.optString("id").ifEmpty { item.optString("_id") }
                if (id.isEmpty() || !seenSet.add(id)) continue
                seen.add(id)
                if (item.optBoolean("isRead", false)) continue

                val title = item.optString("title").ifEmpty { "AskEVA Alert" }
                val message = item.optString("message")
                if (message.isNotEmpty()) {
                    CallMonitorStore.postAlert(ctx, androidNotifId(id), title, message)
                }
            }
            saveSeen(ctx, session.userId, seen)
        } catch (_: Exception) {
        } finally {
            conn?.disconnect()
        }
    }
}

class NotificationSyncWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
    override fun doWork(): Result {
        try {
            val ctx = applicationContext
            if (CallMonitorStore.session(ctx) != null) {
                NotificationSync.poll(ctx)
            }
        } catch (_: Exception) {}
        return Result.success()
    }

    companion object {
        private const val WORK_NAME = "askeva_notification_sync"

        fun schedule(ctx: Context) {
            try {
                val constraints = Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build()
                val request = PeriodicWorkRequestBuilder<NotificationSyncWorker>(15, TimeUnit.MINUTES)
                    .setConstraints(constraints)
                    .build()
                WorkManager.getInstance(ctx.applicationContext)
                    .enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, request)
            } catch (_: Exception) {}
        }

        fun cancel(ctx: Context) {
            try {
                WorkManager.getInstance(ctx.applicationContext).cancelUniqueWork(WORK_NAME)
            } catch (_: Exception) {}
        }
    }
}
