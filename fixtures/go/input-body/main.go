package main

import "net/http"

func handler(w http.ResponseWriter, r *http.Request) {
	defer r.Body.Close()
	_, _ = w.Write([]byte("ok"))
}

func main() {
	http.HandleFunc("POST /items", handler)
}
