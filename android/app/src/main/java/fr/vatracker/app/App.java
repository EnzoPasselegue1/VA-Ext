package fr.vatracker.app;

import android.app.Application;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import java.util.concurrent.TimeUnit;

public class App extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        Store.init(this);
        boolean debuggable = (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        // voiranime blocked by the provider's DNS: the app looks addresses up at Cloudflare (Dns.java)
        Dns.start(debuggable);
        // Test builds: pages inspectable from the computer (chrome://inspect)
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)
            android.webkit.WebView.setWebContentsDebuggingEnabled(true);
        Notifs.channel(this);
        Updater.channel(this);
        // Releases + Drive sync every 15 min, app open or not (CheckWorker)
        PeriodicWorkRequest work = new PeriodicWorkRequest.Builder(CheckWorker.class, 15, TimeUnit.MINUTES)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
        WorkManager.getInstance(this).enqueueUniquePeriodicWork("check", ExistingPeriodicWorkPolicy.KEEP, work);
    }
}
