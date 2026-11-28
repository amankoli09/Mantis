package ignored

import "net/http"

func TestOnly() { http.HandleFunc("/test", nil) }
