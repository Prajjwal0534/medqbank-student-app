package com.medqbank.student;
import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.webkit.*;
import android.net.Uri;
import android.content.Intent;
import android.widget.*;
import android.view.ViewGroup;

public class MainActivity extends Activity {
  private static final String HOME="https://medqbankkk.netlify.app/";
  private WebView web;
  private boolean allowed(Uri u) {
    return "https".equals(u.getScheme()) && "medqbankkk.netlify.app".equals(u.getHost()) &&
      (u.getPort()==-1 || u.getPort()==443) && u.getPath()!=null && (u.getPath().equals("/") || u.getPath().equals("/index.html") || u.getPath().equals("/auth.html"));
  }
  @Override public void onCreate(Bundle saved) {
    super.onCreate(saved);
    web=new WebView(this);
    web.setBackgroundColor(Color.WHITE);
    setContentView(web);
    WebSettings s=web.getSettings();
    s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false); s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setSupportMultipleWindows(false);
    WebView.setWebContentsDebuggingEnabled(false);
    web.setWebViewClient(new WebViewClient(){
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r){
        if(!r.isForMainFrame()) return true;
        Uri u=r.getUrl();
        if(allowed(u)) return false;
        if("https".equals(u.getScheme()) && !"medqbankkk.netlify.app".equals(u.getHost())){
          try { startActivity(new Intent(Intent.ACTION_VIEW,u)); } catch(Exception ignored){}
        }
        return true;
      }
      @Override public void onPageFinished(WebView v, String url){
        if(!allowed(Uri.parse(url))) return;
        v.evaluateJavascript("(function(){if(window.__medStudentGuard)return;window.__medStudentGuard=true;var s=document.createElement('style');s.textContent='.owner-nav,a[href^=\"#/approvals\"]{display:none!important}';document.head.appendChild(s);function guard(){if(location.hash.indexOf('#/approvals')===0)location.replace('#/home');}window.addEventListener('hashchange',guard);guard();})()",null);
      }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e){
        if(r.isForMainFrame()){
          LinearLayout pane=new LinearLayout(MainActivity.this);
          pane.setOrientation(LinearLayout.VERTICAL); pane.setPadding(32,48,32,32);
          TextView msg=new TextView(MainActivity.this);
          msg.setText("MedQBank is unavailable. Check your internet connection and try again.");
          Button retry=new Button(MainActivity.this); retry.setText("Retry");
          retry.setOnClickListener(x->{setContentView(web);web.loadUrl(HOME);});
          pane.addView(msg);pane.addView(retry);setContentView(pane);
        }
      }
    });
    web.loadUrl(HOME);
  }
  @Override public void onBackPressed(){if(web.canGoBack()) web.goBack(); else super.onBackPressed();}
}
