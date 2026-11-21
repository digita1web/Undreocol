<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class OtpCodeMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly string $code,
        public readonly string $recipientName,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: 'Código para cambiar la contraseña — UndreoCol',
        );
    }

    public function content(): Content
    {
        $name = e($this->recipientName);
        $code = e($this->code);

        return new Content(
            htmlString: <<<HTML
                <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1E2D3D;">
                    <h2 style="color: #007A55;">UndreoCol</h2>
                    <p>Hola {$name}:</p>
                    <p>Use este código para cambiar la contraseña de su cuenta. Es válido por 10 minutos.</p>
                    <p style="font-size: 32px; font-weight: 700; letter-spacing: 8px; background: #EEF8F3; padding: 16px 20px; text-align: center; border-radius: 8px; color: #007A55;">{$code}</p>
                    <p>Si usted no pidió cambiar la contraseña, ignore este correo.</p>
                    <p style="color: #64748B; font-size: 12px;">Correo automático de UndreoCol. Por favor no responda este mensaje.</p>
                </div>
                HTML,
        );
    }
}
