package fr.vatracker.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.CancellationSignal;
import android.util.Log;

import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import android.accounts.Account;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;

import java.util.Collections;

/**
 * chrome.identity.getAuthToken for the app: Google access token for the app's hidden Drive
 * folder (same Google Cloud project as the extension, Android OAuth client).
 * And the VA Tracker account (social.js): a Google id_token for Supabase, from the system's
 * "Sign in with Google" sheet (Credential Manager), for the web client Supabase trusts.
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

    /** account: the Google account signed in with in the app (null: the default one) */
    private static AuthorizationRequest request(String account) {
        AuthorizationRequest.Builder b = AuthorizationRequest.builder()
                .setRequestedScopes(Collections.singletonList(new Scope(DRIVE_APPDATA)));
        if (account != null && !account.isEmpty()) b.setAccount(new Account(account, "com.google"));
        return b.build();
    }

    /** activity null (background): only if already consented. */
    static void get(Context ctx, Activity activity, String account, boolean interactive, Callback cb) {
        Identity.getAuthorizationClient(activity != null ? activity : ctx)
                .authorize(request(account))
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

    /** "Sign in with Google": always the account picker, so another account can be chosen. */
    static void idToken(Activity activity, String clientId, String nonce, Callback cb) {
        GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build();
        GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        CredentialManager.create(activity).getCredentialAsync(activity, request, new CancellationSignal(), activity.getMainExecutor(),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse response) {
                        Credential c = response.getCredential();
                        if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                            try {
                                cb.ok(GoogleIdTokenCredential.createFrom(c.getData()).getIdToken());
                            } catch (Exception e) {
                                cb.error("Réponse Google illisible");
                            }
                        } else {
                            cb.error("Réponse Google inattendue");
                        }
                    }

                    @Override
                    public void onError(GetCredentialException e) {
                        Log.w("VAAuth", "idToken", e);
                        cb.error(e instanceof GetCredentialCancellationException ? "cancelled" : String.valueOf(e.getMessage()));
                    }
                });
    }

    static void clear(Context ctx, String token) {
        Identity.getAuthorizationClient(ctx)
                .clearToken(ClearTokenRequest.builder().setToken(token).build());
    }
}
