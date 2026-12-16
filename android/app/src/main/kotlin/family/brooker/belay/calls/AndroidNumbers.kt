package family.brooker.belay.calls

import android.content.Context
import android.telephony.PhoneNumberUtils
import android.telephony.TelephonyManager
import family.brooker.belay.core.calls.EmergencyNumbers
import family.brooker.belay.core.calls.PhoneNumbers
import java.util.Locale

object AndroidNumbers {
    fun emergencyNumbers(context: Context): EmergencyNumbers {
        val app = context.applicationContext
        val telephony = app.getSystemService(TelephonyManager::class.java)
        return object : EmergencyNumbers {
            override fun isEmergency(number: String): Boolean? {
                if (telephony == null) return null
                return try {
                    telephony.isEmergencyNumber(number)
                } catch (e: RuntimeException) {
                    // IllegalStateException while telephony restarts, UnsupportedOperationException without it.
                    null
                }
            }

            override fun e164(number: String): String? = PhoneNumbers.e164(number) ?: formatE164(app, number)
        }
    }

    private fun formatE164(context: Context, dialable: String): String? {
        val country = country(context) ?: return null
        val formatted = try {
            PhoneNumberUtils.formatNumberToE164(dialable, country)
        } catch (e: RuntimeException) {
            null
        }
        return formatted?.takeIf(PhoneNumbers::isE164)
    }

    fun country(context: Context): String? = try {
        val telephony = context.getSystemService(TelephonyManager::class.java)
        listOfNotNull(telephony?.networkCountryIso, telephony?.simCountryIso)
            .map { it.trim().uppercase(Locale.ROOT) }
            .firstOrNull { it.length == 2 }
    } catch (e: RuntimeException) {
        null
    }
}
