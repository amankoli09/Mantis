package main

type Request struct {
	Name string `json:"name" validate:"required"`
	Token *string `header:"X-Token"`
}

func main() {}
