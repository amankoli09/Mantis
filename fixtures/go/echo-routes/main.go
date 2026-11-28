package main

import "github.com/labstack/echo/v4"

func main() {
	e := echo.New()
	v1 := e.Group("/v1")
	v1.POST("/users/:id", func() {})
}
