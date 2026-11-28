package main

import "github.com/gin-gonic/gin"

func handler(c *gin.Context) { c.Status(204) }

func main() {
	r := gin.New()
	r.Any("/anything", handler)
}
