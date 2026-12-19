# Archived Discord M4 lab

This lab exercised the former bidirectional comment-sync experiment. That integration has been removed from the active Worker and Gateway. The historical migration files and stored records remain for compatibility; the lab cannot start a Worker or Gateway and must not be used as an activation procedure.

`npm run discord:lab -- status` inspects leftover process markers and `npm run discord:lab -- stop` stops any legacy local lab processes. `setup`, `start`, and `scheduled` fail closed with a retired-feature message. Existing private test forum content is untouched.
