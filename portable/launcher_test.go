package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestStartupTokenAndRedaction(t *testing.T) {
	for _, x := range []string{
		"another tool http://127.0.0.1:3187/?token=abcdef123",
		"dsh web: http://127.0.0.1:3100/?token=abcdef123",
		"dsh web: https://malicious.invalid/?token=abcdef123",
	} {
		if localStartupURL(x, 3187) != "" {
			t.Fatalf("accepted invalid URL %s", x)
		}
	}
	const startup = "dsh web: http://127.0.0.1:3187/?token=abcdef123"
	if localStartupURL(startup, 3187) == "" || strings.Contains(safe(startup), "abcdef123") {
		t.Fatal("invalid startup parsing or log redaction")
	}
}
func TestLocalPage(t *testing.T) {
	h := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("token") == "sample" {
			http.SetCookie(w, &http.Cookie{Name: "test", Value: "1", Path: "/"})
			http.Redirect(w, r, "/", http.StatusFound)
			return
		}
		if _, e := r.Cookie("test"); e != nil {
			w.WriteHeader(403)
			return
		}
		_, _ = io.WriteString(w, "<html><title>RealDo</title></html>")
	}))
	defer h.Close()
	if e := confirmPage(t.Context(), h.URL+"/?token=sample"); e != nil {
		t.Fatal(e)
	}
	if e := confirmPage(t.Context(), h.URL); e == nil {
		t.Fatal("accepted unverified response")
	}
}
