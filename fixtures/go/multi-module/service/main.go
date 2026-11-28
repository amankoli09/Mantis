package service

import "net/http"

func Handler(w http.ResponseWriter, r *http.Request) {}

func Register() {
	http.HandleFunc("GET /module", Handler)
}
