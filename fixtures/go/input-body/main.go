package main

import (
	"encoding/json"
	"net/http"
)

func handler(w http.ResponseWriter, r *http.Request) {
	defer r.Body.Close()
	var payload struct{ Name string `json:"name"` }
	_ = json.NewDecoder(r.Body).Decode(&payload)
	_, _ = w.Write([]byte("ok"))
}

func main() {
	http.HandleFunc("POST /items", handler)
}
