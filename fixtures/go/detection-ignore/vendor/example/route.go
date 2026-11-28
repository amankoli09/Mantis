package example

import "net/http"

func Ignored() { http.HandleFunc("/vendor", nil) }
