package main

import "net/http"

func auth(next http.Handler) http.Handler { return next }
func handler(w http.ResponseWriter, r *http.Request) {}

func main() {
	http.Handle("GET /private", auth(http.HandlerFunc(handler)))
}
