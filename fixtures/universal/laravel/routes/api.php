<?php
use Illuminate\Support\Facades\Route;
Route::middleware('auth')->prefix('api')->group(function () {
    Route::get('/items', [ItemController::class, 'index']);
    Route::get('/items/{id}', [ItemController::class, 'show']);
    Route::apiResource('widgets', WidgetController::class)->only(['index', 'show']);
});
