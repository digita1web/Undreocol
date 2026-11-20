<?php

namespace App\Exceptions;

use RuntimeException;

/** The reading breaks a business rule; the reader can fix it and resend. */
class ReadingRejected extends RuntimeException
{
    public function __construct(string $message, public readonly ?string $field = null)
    {
        parent::__construct($message);
    }
}
