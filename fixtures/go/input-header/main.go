package main

import "net/http"

func handler(w http.ResponseWriter, r *http.Request) {
	token := r.Header.Get("X-Token")
	_, _ = w.Write([]byte(token))
}

func main() {
	http.HandleFunc("GET /token", handler)
}
