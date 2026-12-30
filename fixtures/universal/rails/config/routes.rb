Rails.application.routes.draw do
  namespace :api do
    resources :items, only: [:index, :show]
    get "/health", to: "health#show"
  end
end
