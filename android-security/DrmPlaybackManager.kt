package io.learnix.security

import android.content.Context
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.drm.DefaultDrmSessionManager
import androidx.media3.exoplayer.drm.FrameworkMediaDrm
import androidx.media3.exoplayer.drm.HttpMediaDrmCallback
import androidx.media3.exoplayer.drm.OfflineLicenseHelper

/**
 * Widevine DRM & Encrypted HLS/DASH playback manager for Learnix Android clients (Media3 / ExoPlayer).
 *
 * Pairs with backend `/api/video/lessons/:lessonId/authorize` short-lived stream tokens and
 * licensed Widevine DRM proxy endpoints.
 */
class DrmPlaybackManager(private val context: Context) {

    fun buildProtectedMediaItem(
        streamUrl: String,
        widevineLicenseUrl: String?,
        streamAuthToken: String,
        offlineKeySetId: ByteArray? = null
    ): MediaItem {
        val builder = MediaItem.Builder().setUri(Uri.parse(streamUrl))

        if (!widevineLicenseUrl.isNullOrBlank()) {
            val drmConfig = MediaItem.DrmConfiguration.Builder(C.WIDEVINE_UUID)
                .setLicenseUri(widevineLicenseUrl)
                .setLicenseRequestHeaders(
                    mapOf("Authorization" to "Bearer $streamAuthToken")
                )
                .apply {
                    if (offlineKeySetId != null) {
                        setKeySetId(offlineKeySetId)
                    }
                }
                .build()
            builder.setDrmConfiguration(drmConfig)
        }

        return builder.build()
    }

    /**
     * Acquires an expiring Widevine offline license keySetId bound to this device's CDM.
     */
    fun acquireOfflineLicense(
        widevineLicenseUrl: String,
        streamAuthToken: String,
        format: androidx.media3.common.Format
    ): ByteArray {
        val dataSourceFactory = DefaultHttpDataSource.Factory()
            .setDefaultRequestProperties(mapOf("Authorization" to "Bearer $streamAuthToken"))

        val drmCallback = HttpMediaDrmCallback(widevineLicenseUrl, dataSourceFactory)
        val helper = OfflineLicenseHelper(
            DefaultDrmSessionManager.Builder()
                .setUuidAndExoMediaDrmProvider(C.WIDEVINE_UUID, FrameworkMediaDrm.DEFAULT_PROVIDER)
                .build(drmCallback),
            androidx.media3.exoplayer.drm.DrmSessionEventListener.EventDispatcher()
        )

        return try {
            helper.downloadLicense(format)
        } finally {
            helper.release()
        }
    }
}
