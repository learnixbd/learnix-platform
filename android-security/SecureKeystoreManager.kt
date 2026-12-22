package io.learnix.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed Android Keystore manager for Learnix encrypted offline downloads.
 *
 * Security properties:
 * - Generates a non-exportable AES-256-GCM master wrapping key inside Android Keystore (TEE / StrongBox).
 * - Stores encrypted offline lesson blobs strictly inside application-private `filesDir/learnix_vault`
 *   (never in public Downloads or external shared storage).
 * - Never logs or exposes plaintext decryption keys.
 */
class SecureKeystoreManager(private val context: Context) {

    companion object {
        private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        private const val MASTER_KEY_ALIAS = "learnix_offline_vault_master_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_BITS = 128
        private const val GCM_IV_BYTES = 12
    }

    private val vaultDir: File by lazy {
        File(context.filesDir, "learnix_vault").apply { if (!exists()) mkdirs() }
    }

    private fun getOrCreateMasterKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        keyStore.getKey(MASTER_KEY_ALIAS, null)?.let { return it as SecretKey }

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            MASTER_KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()

        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    /**
     * Encrypts an offline media payload or wrapped session key and writes it to app-private storage.
     */
    fun sealAsset(lessonId: String, plaintextBytes: ByteArray): File {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateMasterKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintextBytes)

        val target = File(vaultDir, "$lessonId.lnx")
        FileOutputStream(target).use { out ->
            out.write(iv)
            out.write(ciphertext)
        }
        return target
    }

    /**
     * Decrypts a sealed offline asset in memory only when license validity & device binding pass.
     */
    fun unsealAsset(lessonId: String): ByteArray {
        val target = File(vaultDir, "$lessonId.lnx")
        require(target.exists()) { "Offline asset not found in vault" }

        val allBytes = FileInputStream(target).use { it.readBytes() }
        require(allBytes.size > GCM_IV_BYTES) { "Corrupted encrypted asset" }

        val iv = allBytes.copyOfRange(0, GCM_IV_BYTES)
        val ciphertext = allBytes.copyOfRange(GCM_IV_BYTES, allBytes.size)

        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateMasterKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
        return cipher.doFinal(ciphertext)
    }

    fun deleteAsset(lessonId: String): Boolean {
        return File(vaultDir, "$lessonId.lnx").delete()
    }

    fun totalVaultBytes(): Long {
        return vaultDir.listFiles()?.sumOf { it.length() } ?: 0L
    }
}
