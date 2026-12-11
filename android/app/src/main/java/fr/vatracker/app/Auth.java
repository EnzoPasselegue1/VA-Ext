package fr.vatracker.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;

import java.util.Collections;

/**
 * chrome.identity.getAuthToken for the app: Google access token for the app's hidden Drive
 * folder (same Google Cloud project as the extension, Android OAuth client).
 */
final class Auth {
    interface Callback {
        void ok(String token);

        void error(String msg);
    }

    static final int REQUEST = 4201;
    private static final String DRIVE_APPDATA = "https://www.googleapis.com/auth/drive.appdata";
    private static Callback waiting; // interactive request shown by MainActivity

    private Auth() {}

    private static AuthorizationRequest request() {
        return AuthorizationRequest.builder()
                .setRequestedScopes(Collections.singletonList(new Scope(DRIVE_APPDATA)))
                .build();
    }

    /** activity null (background): only if already consented. */
    static void get(Context ctx, Activity activity, boolean interactive, Callback cb) {
        Identity.getAuthorizationClient(activity != null ? activity : ctx)
                .authorize(request())
                .addOnSuccessListener(r -> {
                    if (!r.hasResolution()) {
                        cb.ok(r.getAccessToken());
                    } else if (interactive && activity != null) {
                        waiting = cb;
                        try {
                            activity.startIntentSenderForResult(r.getPendingIntent().getIntentSender(), REQUEST, null, 0, 0, 0);
                        } catch (Exception e) {
                            waiting = null;
                            cb.error("OAuth2 consent failed: " + e.getMessage());
                        }
                    } else {
                        cb.error("Not signed in: OAuth2 consent required");
                    }
                })
                .addOnFailureListener(e -> {
                    Log.w("VAAuth", "authorize", e);
                    cb.error("OAuth2: " + e.getMessage());
                });
    }

    /** From MainActivity.onActivityResult */
    static void onResult(Activity activity, int resultCode, Intent data) {
        Callback cb = waiting;
        waiting = null;
        if (cb == null) return;
        try {
            AuthorizationResult r = Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data);
            if (r.getAccessToken() != null) cb.ok(r.getAccessToken());
            else cb.error("The user did not approve access.");
        } catch (Exception e) {
            cb.error("The user did not approve access.");
        }
    }

    static void clear(Context ctx, String token) {
        Identity.getAuthorizationClient(ctx)
                .clearToken(ClearTokenRequest.builder().setToken(token).build());
    }
}
