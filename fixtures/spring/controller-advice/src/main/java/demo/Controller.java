package demo; import org.springframework.web.bind.annotation.*;
@ControllerAdvice class Controller { @ExceptionHandler(Exception.class) Object errors() { return null; } }
